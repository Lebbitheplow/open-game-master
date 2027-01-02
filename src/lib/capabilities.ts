import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import { versionedRoot } from "@/lib/api-root-logic";
import { configValue, getGlobalConfig } from "@/lib/app-config";
import { comfyModelPicked } from "@/lib/comfyui";
import { openAiImagesConfigured, openAiImagesNeedModel } from "@/lib/openai-images";
import { sttInputs } from "@/lib/stt";
import { pickSttBackend, sttWantsWav, whisperSwitchedOff, type SttBackend } from "@/lib/stt-logic";
import { configuredDefaultStorySettings } from "@/lib/runtime-defaults";
import { endpointKind } from "@/lib/dm/sampling-logic";
import { serverEnv } from "@/lib/server-env";
import { voiceConfig, type VoiceMode } from "@/lib/voice/config";
import { harnessConfig, probeHarness } from "@/lib/harness/status";
import { isHarnessId } from "@/lib/harness/types";
import { harnessImagesReady } from "@/lib/harness/images";
import { soleListedModel, speechServerAnswered } from "@/lib/model-registry/discovery";
import type { StorySettings } from "@/lib/types";
import { kokoroInstalled } from "@/lib/kokoro-install";
import { isOpenAiHost, narrationModel, ttsBackend, type TtsBackend, type TtsProvider } from "@/lib/tts-backend";

// What this server can actually do, derived from the same resolution the DM
// path uses (configuredDefaultStorySettings, admin settings, env), not from
// env vars alone. /api/capabilities serves this to any logged-in user so the
// campaign creator can stop offering an AI DM that cannot exist.
//
// The decision logic (what counts as configured, cache expiry) lives in the
// exported pure functions below so scripts/test-capabilities.mjs can drive
// them without HTTP. Probe state lives on globalThis to survive dev HMR
// reloads, same pattern as src/lib/login-throttle.ts.

export type Capabilities = {
  // `model` is the storyteller's name for the title screen's status line
  // ("The DM is awake · qwen3.6-35b"); empty when nothing is configured.
  story: { configured: boolean; reachable: boolean; model: string; backendProbe: boolean };
  utility: { configured: boolean };
  // openaiPlace: where the OpenAI-kind image backend sends its requests,
  // "local" or the host's name (see `place` below). needsModel: the backend
  // is there (a key, or a ComfyUI that answers) but no model is picked, so
  // nothing is painted until an admin picks one; configured is then false.
  images: { configured: boolean; reachable: boolean; backend: string; openaiPlace: string; needsModel: boolean };
  // provider: the kind of speech server (src/lib/tts-backend.ts). place: where
  // passages are sent, "local" for this machine or its own network, else the
  // host's name, so a table can see whether narration leaves the building.
  // needsModel: an OpenAI-kind server is there, but no model is picked and
  // it does not list exactly one, so nothing is read aloud.
  tts: { builtin?: boolean; configured: boolean; reachable: boolean; provider: TtsProvider; place: string; needsModel: boolean };
  // backend: which engine /api/stt will use; wantsWav: whether the browser
  // must send 16 kHz WAV instead of its own recording (the built-in engine).
  stt: { configured: boolean; backend: SttBackend; wantsWav: boolean };
  // transcribes: whether voice-chat transcription can write anything down
  // (the transcript route's own check, src/lib/stt.ts sttAvailable).
  voice: { enabled: boolean; mode: VoiceMode; transcribes: boolean };
  // What this server's routes offer beyond its backends, one flag per
  // control an older host lacks (SERVER_FEATURES below).
  features: ServerFeatures;
  // The server's language (global config serverLanguage): new campaigns
  // start in it. Absent on a host older than the language picker.
  language?: TableLanguage;
};

// The apps' own screens can be newer than the host they are opened on. A
// control that needs a route or a field the host may not have waits for its
// flag here (src/lib/use-capabilities.ts hostOffers), so an older host keeps
// the app's screens and simply shows no such control, rather than the app
// dropping it to its own pages over one button. Constant per release: a flag
// only ever says this server's code has the thing.
export const SERVER_FEATURES = {
  appearanceThemes: true,
  // The story in each player's language (src/lib/dm/story-translation.ts):
  // POST /messages/[id]/translate and the `storyTranslation` setting. An
  // older host has neither, so "Translate" and the host's switch hide there.
  storyTranslation: true,
  // The sanctuary (src/app/sanctuary, /api/sanctuary): the creatures a
  // player's characters gathered, kept across campaigns. An older host has
  // no such page, so the home menu, the account menu and the friends list
  // leave out their ways in.
  sanctuary: true,
  // The Codex (notes wave C1, /api/campaigns/[id]/codex): the people and
  // places the party has met, and the GM's rename everywhere. An older host
  // has no such route, so the Story tab leaves its Codex section out.
  codex: true,
  // Themes players make in a workshop (src/lib/db/custom-themes.ts).
  customThemes: true,
  // Extra feats (issue 1542): `gifts` on PATCH /sheets/[id], which an older
  // host drops unread, and /api/characters/[id]/feats, which it answers with a
  // 404. There the lead's editor writes bare feat names as it always did.
  extraFeats: true,
  // Several realms in one campaign (issue 1352): /api/campaigns/[id]/realms,
  // `?realm=` and `realmId` on /overworld, and the realm fields of its
  // answer. An older host has one region map, so the realm switcher and the
  // "New realm" control hide there.
  realms: true,
  // A place moved to another realm from the region map and from its
  // WorldForge entry (issue 1536): GET /realms/place-move, the `moved` answer
  // and `putBack` of PATCH /realms/[id], and `realmId` on a WorldForge place.
  // An older host has neither the review nor the Undo, so the two buttons
  // hide there and the area list's picker moves a place as it always did.
  placeRealmMove: true,
  // Pop scares: story-settings' `popScares`, the Illustrate form's scare
  // fields and the `scare` event (src/lib/dm/scare-logic.ts). An older host
  // drops the field unread, so its switch would never stay on.
  popScares: true,
  // The level-up's "change a choice": PATCH sheet's `levelUpChanges`, which
  // an older host drops unread (Storm Aura's environment, an invocation).
  levelUpChanges: true,
  // A sorcerer origin's own spell replaced at a level-up: levelUpForget
  // naming it, which an older host refuses as a spell the character does
  // not know (src/lib/dm/ar-ws-origin-swap.ts).
  originSpellSwap: true,
  // "Import an adventure PDF" in the workshop and in WorldForge: the
  // /api/pdf-imports routes, which an older host answers with a 404.
  pdfImport: true,
  // "Paint a portrait" on a companion's card (issue 569):
  // POST /api/campaigns/[id]/companions/[characterId]/portrait.
  companionPortrait: true,
  // A companion's Background and Skills in the GM console's "Add a
  // companion": add_companion's `background` and `skills`, which an older
  // host drops unread and picks the first skills on the class's list.
  companionTraining: true,
  // "Save to my characters" on a companion's card, and a companion built at
  // the table kept in its builder's characters (the builder says so):
  // POST /api/campaigns/[id]/companions/[characterId]/keep.
  keepCompanion: true,
  // Loot no list holds marked in the lead's Adjust dialog, with "Give it
  // stats" into the workshop: GET /api/campaigns/[id]/sheets/[sheetId]/
  // unknown-gear, which an older host answers with a 404.
  unknownGear: true,
  // More than six expertise on a sheet (a rogue 6 / bard 10 holds eight):
  // an older host's sheet schema refuses the save with its raw message, so
  // the Adjust dialog stops at six there and says why in plain words.
  moreExpertise: true,
  // "Hopes for this story" on a character (the builder's Hero step and the
  // sheet in play): the `hopes` field an older host drops while answering
  // the save as done.
  storyHopes: true,
  // A character's personality (trait, ideal, bond, flaw) in the builder's
  // Identity step and on the sheet in play: the `persona` field an older
  // host drops while answering the save as done.
  persona: true,
  // "Add a second class" in the builder (backlog F9): a class list on a new
  // character, which an older host folds into one class.
  builderMulticlass: true,
  // End the session and start the next (issue 586): POST
  // /api/campaigns/[id]/session, `sessionHold` in the table's snapshot, and
  // `nextSession` on the home list.
  sessions: true,
  // Session recaps (src/lib/dm/session-recap.ts): GET/POST
  // /api/campaigns/[id]/session-recaps and .../[number], Story > Sessions,
  // the "Last session" card, `sessionRecap` on the home list, and `href` on
  // a bell row. An older host shows none of them.
  sessionRecaps: true,
  // The story can end (src/lib/dm/story-ending.ts): `storyEnding` in the
  // table's snapshot and the `story_ending` event, POST
  // /api/campaigns/[id]/arc/ending for the lead's answer, and `rest` on the
  // arc's saga. An older host plans a sequel by itself and asks nobody.
  storyEnding: true,
  // "Bring in a new hero" for a player whose heroes have all fallen: the
  // seat doors let them in at a table that plays one character each, and
  // GET /sheet answers the level the replacement joins at
  // (src/lib/characters/hero-door.ts). An older host refuses the seat.
  fallenHeroes: true,
  // Posting to a campaign's Discord channel (docs/sharing.md): GET/PUT
  // /api/campaigns/[id]/discord, its test and share routes, and the recap the
  // server posts when a session ends. An older host has no channel to post to,
  // so the share dialog's "Send to our Discord" and the settings row hide.
  discordPosts: true,
  // A session's recap in the campaign's Discord channel, from the session
  // recaps (src/lib/discord/recap-post.ts): GET/POST
  // /api/campaigns/[id]/session-recaps/[number]/discord, the post box in the
  // GM's recap ("Post to Discord", "Update the post"), and the webhook's
  // name, mask and "gone" in GET /discord. An older host posts its own
  // recap at the session's end and shows no post box.
  discordRecaps: true,
  // An enemy's Dash, Disengage and Dodge (issue #621): take_action with
  // enemyId for any of them, the Monster Hand's cards for them, and
  // `movement` on an enemy's actions in the GM's view of the fight. An older
  // host reads enemyId as the escaping enemy only.
  enemyActions: true,
  // An instant blast's card laid on the battle map (issue 570): the Hand
  // sends a Fireball's square, which an older host could not catch anyone
  // in, so its blasts stay aimed at one enemy there.
  handBlasts: true,
  // Fire Storm's ten cubes, laid from one square to another. An older host
  // catches one cube's creatures and drops the second square, so the card
  // lays that one cube there (hand-area.ts areaForHost).
  cubeStorms: true,
  // A casting shared out among creatures in the Hand (issue 570): the
  // message's `shares`, which an older host drops and resolves as the aimed
  // creature alone, so the split stays shut there.
  handShares: true,
  // A card for each spell a wand, a staff, a scroll or another item casts
  // (hand-items.ts): an older host's actions route reads an item's spell
  // only out of a Ring of Spell Storing and refuses the rest, so they stay
  // typed there.
  handItemCasts: true,
  // What each connected agent's receiver or poll link wakes, and a link
  // that stopped and why, on Settings > Connected agents (issue 654): the
  // `links` and `stoppedLinks` fields of GET /api/profile/agents.
  agentLinks: true,
  // OAuth sign-in for /api/mcp (src/lib/agents/oauth.ts): an app given only
  // the MCP address, such as a Claude custom connector, signs in through
  // this server's Connect an app page. Settings > Connected agents says so
  // only on a host that offers it.
  mcpOAuth: true,
  // take_action's toward (issue #666): a Dash or Disengage walks the mover
  // beside someone in the same call. The console shows the fields only on a host
  // that reads them; an older one drops them unread.
  moveWithAction: true,
  // take_action's wake (audit 2026-11-16, Y17): a creature within 5 feet
  // shaken out of Sleep or Hypnotic Pattern. The Hand's Wake card and the
  // console's "Shake awake" ask for it; an older host refuses the action.
  shakeAwake: true,
  // take_action's rally (issue 1501, step 3): an enemy spends its action to
  // call the broken on its side back, and the server rolls their saves. The
  // console's "Rally the broken" asks for it; an older host refuses the
  // action.
  enemyRally: true,
  // take_action's steady_aim: a rogue who has not moved spends the bonus
  // action for advantage on their next attack and a speed of 0. The Hand's
  // Steady Aim card and the console ask for it; an older host refuses it.
  steadyAim: true,
  // The Hand's Mount card (hand-mount-logic.ts): the "mount" action of a
  // basic card and the creature it names. An older host's actions route
  // refuses the message, so the card is not dealt there.
  mountCard: true,
  // An improvised action in a fight (take_action improvise): the console's
  // Improvise, the improvised action Ready holds, and every skill for its
  // check. An older host refuses the action and takes only Perception or
  // Investigation for a Search, so the console offers neither there.
  improvisedActions: true,
  // Every open hit on a character, each with its id, in the encounter's
  // `lastHits`, and a reaction card's `hit` (issue 685): the Hand offers a
  // card per hit and sends the one it answers. An older host keeps one hit
  // per character and drops `hit` unread, so the Hand sends none there.
  reactionHits: true,
  // A companion's reaction cards (issue 685): the actions route takes one
  // off the companion's turn from its commander, or from the GM seat for a
  // companion nobody commands at a table a person runs. An older host
  // refuses both, so the Hand offers no companion's reaction there.
  companionReactions: true,
  // "Speaking as" in the composer for another hero's reaction (issue 685):
  // the actions route's `reaction`, which an older host drops and refuses
  // the hero as off their turn, so the choice stays hidden there.
  typedReactions: true,
  // The GM seat plays the turn of a companion nobody commands at a table a
  // person runs (src/lib/dm/companion-command.ts gmCompanionTurn): the
  // actions route takes that companion's cards and Do, and End turn ends its
  // turn. An older host refuses all three as "another character's turn", so
  // the seat keeps the monsters' hand and Skip turn there.
  gmCompanionTurns: true,
  // "Open to more than one partner" beside "Drawn to" (issue 642): the
  // attraction's `open`, which an older host drops while saving the rest,
  // so the switch stays hidden there.
  openRelationships: true,
  // An NPC's race (the Race select beside Gender in the NPC form and in the
  // console's Write an NPC, set_npc's `race`) and a foe's race and gender on
  // the console's fight line ("bandit race elf gender female"): an older host
  // drops the race unread and reads that line as one unknown monster, so the
  // selects stay hidden and the line's help says nothing of them there.
  npcRace: true,
  // Who a fight goes on without (start_encounter's absent, issue 740): an
  // older host strips the field unread and stages everyone the console's
  // "Not at this fight" named, so it stays hidden there.
  fightAbsent: true,
  // Who was ready before a fight began (start_encounter's readied, arc run
  // F141) and a buff cast again while it runs (cast_buff's renew, F112): an
  // older host strips both unread, so the console's fields stay hidden there.
  fightReadied: true,
  castRenew: true,
  // A fight with the party inside a building (issue 743): the console's two
  // questions. An older host drops start_encounter's building unread and opens
  // the fight on open ground, so they stay hidden there.
  fightInBuilding: true,
  // How a prepared fight opens, asked as the GM deploys it (the Deploy
  // dialog, DeployOpeningDialog.tsx): the deploy route's body. An older host
  // reads no body and deploys the fight as prepared, so the dialog stays
  // hidden there and Deploy deploys at once.
  deployOpening: true,
  // A declaration's parts in one call (PR 749): the console's "Made with"
  // on an attack, a journey's Days and a blow's Blows. An older host strips
  // all three unread (a flurry strike swung as the Attack action's, one day
  // or one blow where many were asked), so they stay hidden there, and the
  // attack's field is that host's bonusAttack.
  actionParts: true,
  // damage_object's `bound` (the console's "Manacles on"): whose set of
  // manacles is struck when several creatures are bound. An older host
  // strips it unread and refuses the blow, so the field stays hidden there.
  manaclesBound: true,
  // enemy_attack's and pet_attack's `charged`, and pc_attack's for a form's
  // or summoned creature's Charge or Pounce (the console's "Ran straight at
  // the target first"): with no board, the run a charge rides. An older
  // host strips the first two unread and reads pc_attack's for Charger
  // alone, so the two stay hidden there and pc_attack's reads as Charger's.
  chargeRuns: true,
  // apply_hazard's `place` (the console hazard form's "Set it on the board"
  // and its square): a named trap set hidden on the board. An older host
  // strips it unread and springs the trap at once, so the fields stay
  // hidden there.
  setTraps: true,
  // learn_spell's `from` (the console's "Copied into their book from"): a copy
  // from a scroll rolls the Arcana check and uses the scroll up. An older
  // host strips it unread and copies with no check, so it stays hidden there.
  scrollCopy: true,
  // learn_spell's `from` "own": a wizard's own spell copied into a spare book
  // they carry. An older host refuses the value, so it stays hidden there.
  spareBook: true,
  // cast_at_player's `petName` (the console's "Their pet"): the pet makes the
  // save. An older host strips it unread and forces the save on the owner,
  // so it stays hidden there.
  petSaves: true,
  // heal's `petName` (the console's "Their pet"): the pet is healed. An
  // older host strips it unread and heals the owner, so it stays hidden there.
  petHealing: true,
  // use_spell_slot's `onNpc` (the console's "Cast on someone with no
  // sheet"): a healing spell or a buff lands on a villager or a stray dog.
  // An older host strips it unread and answers that the spell needs another
  // tool, so it stays hidden there.
  castOnNpc: true,
  // use_resource's `onNpc` (the console's "Used on someone with no sheet"):
  // Lay on Hands on a villager spends the pool. An older host strips it
  // unread and heals the paladin instead, so it stays hidden there.
  featureOnNpc: true,
  // take_action's `petName` (the console's "Their familiar helps"): the
  // familiar takes the Help action. An older host strips it unread and the
  // character helps with their own action, so it stays hidden there.
  familiarHelp: true,
  // enemy_attack's `targetPet` (the console's "At their pet"): the creature
  // strikes the pet at its own AC and conditions. An older host strips it
  // unread and strikes the owner, so it stays hidden there.
  petStrikes: true,
  // apply_hazard's `enemyIds` (the console's "Enemies caught in it"): each
  // enemy saves from its stat block. An older host strips it unread and
  // catches nobody, so it stays hidden there.
  enemyHazards: true,
  // apply_hazard's frigid_water type and its `minutes`: an older host knows
  // no such hazard and refuses it, so the choice stays hidden there.
  frigidWater: true,
  // A workshop item's checks.lockBonus (the item editor's "picking locks"
  // chip under "A bonus to these checks", Gloves of Thievery's lock pick).
  // An older host's item schema strips it unread, so the bonus an author set
  // would be gone on save without a word: the chip stays hidden there.
  itemLockBonus: true,
  // A test fight's moment saved as its prepared fight's set-up (issue 685):
  // "Save as set-up" on the test table (POST /api/campaigns/[id]/fight-setup)
  // and "Remove its set-up" on the fight, which an older host answers with
  // a 404, so neither shows there.
  fightSetups: true,
  // "Turn trace" on a test fight's banner (issue 685): GET
  // /api/campaigns/[id]/turn-trace, every call the GM made and what the
  // engine answered, which an older host answers with a 404.
  turnTrace: true,
  // The Dice button on a test fight's banner (issue 685): GET, PUT and
  // DELETE /api/campaigns/[id]/dice-script, a seed and forced faces for the
  // test table's own dice, which an older host answers with a 404.
  diceScripts: true,
  // Allies at a test fight (issue 685): the test-fight route's `allyIds`,
  // which an older host drops unread and starts the test without them, so
  // the Test fight sheet offers no allies there.
  testFightAllies: true,
  // The workshop's fight simulator: POST /api/workshops/[id]/fight-sim, a
  // fight played out a few hundred times for the Test fight sheet, and the
  // test-fight route's `creature` (a bestiary creature tested alone) and
  // `condition` (how the party starts). An older host answers the
  // simulator with a 404 and starts every test fresh, from a prepared fight
  // only, so the sheet shows none of the three there.
  fightSimulator: true,
  // The bestiary's "Draft a creature" (POST .../dm/bestiary/draft): a line,
  // a rating, a role and a place drafted by a model or rolled from the
  // catalogue, every number from the rating.
  creatureDraft: true,
  // The workshop as an adventure book: POST
  // /api/campaigns/[id]/dm/bundle/book and the book's typefaces under
  // /assets/fonts/book. An older host has neither, so the Share panel
  // offers no PDF there.
  adventureBook: true,
  // Choosing what goes in that book: GET .../dm/bundle/book lists what the
  // workshop holds and its POST takes `only`. An older host ignores the
  // choice and sends everything, so there the button makes the whole book.
  bookContents: true,
  // The quick PDF: that POST takes `quick`, a book of the whole workshop
  // with no form filled in, and answers with the workshop's theme. An older
  // host asks for the credits first, so there the button stays hidden.
  quickBook: true,
  // "Resolve as played" on a waiting row of the GM console (issue 685):
  // GET and POST /api/campaigns/[id]/dm/resolve-card and the message's
  // `cardResolvedAt`. An older host has neither, so the button stays hidden.
  resolveAsPlayed: true,
  // A card that rides with a typed message outside a fight (discussion
  // 1762): the actions route takes the intent's `attached` and `amount`,
  // resolves the card first and still reads the words. An older host would
  // take the card and treat the words as its sentence, so the folded hand
  // by the message box stays hidden there.
  attachedCards: true,
  // The GM's table timer and standby screen: /dm/timer, /dm/curtain, the
  // snapshot's tableTimer and curtain, and their events
  // (src/lib/dm/table-timer.ts, table-curtain.ts). An older host has neither
  // route, so its GM is not offered the buttons.
  gmTableTools: true,
  // A board view can offer the owner of a PC a shared cosmetic choice.
  boardPcStyles: true,
  // A prepared fight's Events (issue 685): the extras' `events`, which an
  // older host drops while saving the rest of the plan and never runs, so
  // the Events section of the fight's plan stays hidden there.
  fightEvents: true,
  // "The ground changes" among a prepared fight's events (issue 685): an
  // action naming squares of the fight's prepared map, which an older
  // host's prep routes refuse as an event they cannot read, so the editor
  // offers it only here.
  fightGround: true,
  // A legendary creature's legendary actions and the lair's on initiative
  // count 20 as cards in the GM's monsters' Hand (issue 685 audit): the
  // `legendary` and `lair` fields on an enemy's actions in the GM's view of
  // the fight, sent only while they can be taken. An older host sends
  // neither, so the console's forms stay the only way there.
  legendaryCards: true,
  // The GM seat plays a hero dominated by the other side card by card at a
  // table a person runs (src/lib/dm/companion-command.ts gmCompanionTurn):
  // the actions route takes that hero's cards and Do from the GM seat, and
  // End turn ends the turn. An older host refuses them, so its Hand and box
  // stay closed there and "Play their turn for me" plays the basic turn.
  gmDominatedTurns: true,
  // The creature picker on a summoning spell's card (issue 685): GET
  // /api/campaigns/[id]/summons and the card's `count`, which an older host
  // answers with a 404 and drops unread, so its summon cards ask nothing
  // and wait for the GM as before.
  summonPicker: true,
  // The meal field on the console's pass_time, travel and take_rest (issue
  // 793): an older host drops `meal` unread and the party eats from the pack.
  suppliesMeal: true,
  // The after-the-roll card (src/lib/dm/after-roll.ts): a parked roll's
  // `thrown` dice and POST /api/campaigns/[id]/pending-rolls/[id]/after-roll.
  // An older host never parks a roll that way, so the card never draws there.
  afterRollChoice: true,
  // The ask before a character's opportunity attack (src/lib/dm/opportunity-ask.ts):
  // a parked roll with parkedFor "opportunity" and its `carry.ask`, answered
  // Strike or Let it go on POST /api/campaigns/[id]/pending-rolls/[id]/opportunity.
  // An older host never asks (it takes the swing), so the card never draws there.
  opportunityAsk: true,
  // Divine Smite on that card (G10): the ask's `smiteSlot`, answered with
  // `smite: true` beside `strike`. An older host's route refuses the field,
  // so the app draws the smite button only where the host offers it.
  opportunitySmite: true,
  // Magic ammunition (G18): pc_attack's `ammo`, the console's Ammunition
  // field and a weapon card's pick of the +1 arrows it can fire (hand-ammo.ts).
  // An older host strips `ammo` unread and fires ordinary arrows, so the app
  // offers the pick only where the host reads it.
  magicAmmo: true,
  // The Flurry of Blows card names its creature, and the host makes both
  // strikes. An older host reads the same card as the ki spent and no more, so
  // the app keeps the card that says to play Unarmed strike next.
  flurryAims: true,
  // pc_attack's `overchannel`, for an attack spell at its maximum damage. An
  // older host strips it unread and rolls the dice, so the console hides it.
  attackOverchannel: true,
  // Watching a fight for Portent (src/lib/dm/foresight.ts): POST
  // /api/campaigns/[id]/foresight turns the stops on, and a stop's card
  // answers on pending-rolls/[id]/watch. An older host answers 404, so the
  // button is not drawn there and the numbers wait on the wizard's own rolls.
  portentWatch: true,
  // Cosmic Omen and Restore Balance before the roll (issue #908,
  // src/lib/dm/before-roll-logic.ts): POST
  // /api/campaigns/[id]/pending-rolls/[id]/before-roll on the holder's own
  // check or save, `shift` at a watch stop for another's, and the Watch
  // toggle out of a fight (foresight route, TABLE_WATCH). An older host has
  // none of these, so neither the buttons nor the toggle are drawn there.
  beforeRollWatch: true,
  // Watching a fight for Chronal Shift, and the "whose roll" pick at a stop
  // (src/lib/dm/foresight.ts, chronal-shift.ts): POST
  // /api/campaigns/[id]/foresight takes a Chronurgy wizard with no Portent
  // number, and pending-rolls/[id]/watch takes `shift` and `choice`. An older
  // host refuses the first, so the button is drawn only here.
  chronalWatch: true,
  // Watching a fight for Flash of Genius or Favored by the Gods on a save the
  // server throws inside a call (src/lib/dm/foresight.ts, chronal-shift.ts
  // takeSaveHelp): POST /api/campaigns/[id]/foresight takes an artificer or a
  // divine soul, and a stop's `power` may name either. An older host refuses
  // the first, so the button is drawn only here.
  saveWatch: true,
  // A pointer move held for a watch stop (src/lib/dm/turn-hold.ts): the
  // public encounter's `turnHeld`, which the End Turn controls show while the
  // move waits on a watcher. An older host never holds a move, so nothing is
  // drawn there.
  turnHold: true,
  // A short line said out of turn in a fight (src/lib/dm/fight-aside-logic.ts):
  // the actions route takes a Say from a hero whose turn it is not. An older
  // host answers 409, so the composer keeps Say shut off the turn there.
  fightAside: true,
  // The owed picks on a character sheet (issue #833): POST
  // /api/campaigns/[id]/sheet/owed makes a pick the character's levels
  // earned and no level-up offered (a dragon ancestor, a favored enemy, a
  // fighting style), outside a level-up. An older host answers 404, so the
  // sheet only lists the pick as owed there.
  owedPicks: true,
  // A ritual book's two rituals (issue #1769): a warlock's Book of Ancient
  // Secrets takes them in featChoices at a level-up and in POST /sheet/owed,
  // as it does an option's own training (Aspect of the Beast's Tiger). An
  // older host drops the first unread and refuses the second, so neither is
  // offered there.
  ritualBookPicks: true,
  // Every choice a level left open, made on the character sheet at any time
  // (src/lib/characters/owed-on-sheet.ts): GET /api/campaigns/[id]/sheet/owed
  // says which (a subclass, improvements, skills, expertise, spells) and
  // POST's `picks` makes them. An older host leaves them to the next
  // level-up, so the sheet only lists them there.
  owedOnSheet: true,
  // A workshop subclass's own choices (issue #833): the archetype's
  // `choices` field (a bloodline, an element, each option's damage type,
  // resistances, skills, languages and spells), which the workshop's
  // subclass editor writes. An older host drops the field on save, so the
  // editor shows its "Let the player choose" section only here.
  subclassChoices: true,
  // Spells on a workshop species and on each option of its player's choice
  // (issue #833): the species editor's spell rows, which an older host
  // drops unread on save.
  speciesSpells: true,
  // A workshop option pool (homebrew kind "option_pool") and the `pools` a
  // workshop class or subclass teaches (src/lib/srd/workshop-pools.ts).
  // An older host refuses the kind and drops the field, so the workshop
  // shows neither.
  optionPools: true,
  // A workshop species' flying, swimming and climbing speeds in its `speed`
  // block and on its choice's options (src/lib/homebrew/species-speeds.ts).
  // An older host keeps the walking speed only.
  speciesSpeeds: true,
  // A workshop species' own faces (issue 1375): its `pictures` and
  // `appearance`, /api/homebrew/[id]/pictures and the face route a hero of
  // the species is drawn by. An older host drops the fields unread on save,
  // so the species editor offers its Pictures section only here.
  speciesPictures: true,
  // A workshop class's list of its own and a workshop subclass's additions
  // to its class's list (issue #833): the class's `spellList`/`spellStyle`,
  // the subclass's `expanded` and a homebrew spell tagged with a workshop
  // class. An older host drops the fields unread (the class falls back to
  // the wizard's list), so the editor offers none of them there.
  customSpellLists: true,
  // A workshop feature's limited uses (src/lib/srd/workshop-uses.ts): the
  // `uses` on a class or subclass feature row and a feat, a background's
  // `featureUses` and a species' `traitUses`, each a card in the Hand. An
  // older host drops the fields unread on save, so the editors offer the
  // "Limited use" section only here.
  workshopUses: true,
  // A workshop feature's standing effects (src/lib/srd/workshop-effects.ts):
  // the `effects` on a class or subclass feature row and a feat, a
  // background's `featureEffects` and a species' `traitEffects`, added to
  // the AC, saves, defences and speeds with a magic item's. An older host
  // drops the fields unread on save, so the editors offer the "Always on"
  // section only here.
  featureEffects: true,
  // A workshop feature's actions (src/lib/srd/feature-actions.ts): the
  // `actions` on a class or subclass feature row, a feat, an option pool's
  // option and a magic item, a background's `featureActions` and a species'
  // `traitActions`, each a card the table plays through the spell tools. An
  // older host drops the fields unread on save, so the editors offer the
  // "Actions" section only here.
  featureActions: true,
  // Items that grow and items that take enhancements (the living world
  // build-out): a workshop magic item's `growth` and `recipe`, the
  // "enhancement" entry kind, a sheet row's `growth` and `enhancements`, and
  // POST /api/campaigns/[id]/sheet/item-magic for the GM's award and laying
  // on. An older host drops the fields unread on save and has no route, so
  // the editors and the sheet offer them only here.
  evolvingItems: true,
  // Languages made in the workshop (issue #1609): the "language" entry kind
  // and GET /api/content/languages. An older host refuses the kind and has no
  // such list, so the shelf and the pickers offer them only here.
  customLanguages: true,
  // A lore passage written in a language (":::language Elvish", issue
  // #1609): the players whose hero does not read it are never sent it. An
  // older host sends the words to everybody, so the editor offers the fence
  // only here.
  sealedWriting: true,
  // A language's dictionary and the notes on speaking it (issue #1609): two
  // fields of the "language" entry and GET /api/campaigns/<id>/languages. An
  // older host drops the fields and has no such route, so the form shows them
  // and a page asks for them only here.
  languageDictionary: true,
  // The light on the viewer's own square in the board view
  // (`PlayerMapView.self.bright`, src/lib/battlemap/view-tactics.ts): the Hand
  // shuts a card that works only in dim light or darkness (Shadow Step, Cloak
  // of Shadows, Steps of Night, One with Shadows) while the square is bright. An older host sends no such
  // field, so the Hand deals those cards there as it always did.
  handSquareLight: true,
  // The player's map view carries, in `feet`, how far each creature stands
  // from an area the viewer's character keeps on the board
  // (src/lib/battlemap/zone-feet.ts): the Hand withholds Guardian Coil's
  // card beyond the tentacle's 10 feet. An older host sends none and the
  // card is dealt as before, the engine judging the reach.
  ownZoneFeet: true,
  // "Riding in" on the console's Travel (travel `aboard`): riders aboard a
  // wagon or a ship make no forced-march saves. An older host drops it
  // unread and counts the ride as a march, so the field stays hidden there.
  carriedTravel: true,
  // A warlock's Mystic Arcanum held on top of the spells known
  // (src/lib/srd/mystic-arcanum.ts): an older host counts the arcanum
  // inside the column and refuses the level-up dialog's extra pick.
  mysticArcanum: true,
  // PATCH sheet's `levelUpTools`, the tool a new class's grant leaves to the
  // player (a bard's instrument); an older host drops it unread.
  multiclassTools: true,
  // The warning that the embedding model cannot read a table's language
  // (issue #984): GET /api/embeddings/language, which an older host answers
  // with a 404, so the screens ask nothing there.
  embeddingLanguage: true,
  embeddingEnglishAvailability: true,
  turkishTableLanguage: true,
  // Take back and rewrite the newest move: POST
  // /api/campaigns/[id]/messages/[messageId]/take-back, which an older host
  // answers with a 404, so the screens offer nothing there.
  takeBackMove: true,
  // "Aboard a boat or cart" on the console's Move the party (move_party
  // `aboard`): what lies on its deck comes along. An older host drops it
  // unread and leaves the deck's things behind, so the field stays hidden.
  carriedDeck: true,
  // "By roll type" in the dice picker (who rolls your dice): `diceRolls` on
  // PATCH members/me, which an older host drops unread while taking the two
  // flags sent beside it. The picker offers its three kinds of dice there
  // and no choice by roll type.
  diceByRollType: true,
  // The workshop's "Borrow a feature" box asks GET /api/content/features
  // for the class and subclass features past the SRD's twelve classes (the
  // settings' classes, the pack's own subclasses, the table's workshop
  // ones), which an older host answers with a 404. The box asks nothing
  // there and searches the browser's own tables, as it always did.
  featureSearch: true,
  // An item's "Heals" in the workshop (`heals` in its data): what eating,
  // drinking or using it heals, rolled by use_item and dealt as a Hand card.
  // An older host drops it unread, so the field stays hidden there.
  itemHeals: true,
  // A magic weapon's "Save on a hit" rows in the workshop (`onHit` in its
  // weaponRiders): the save a creature hit makes or falls to a condition,
  // as Giant Slayer's. An older host's schema drops them unread, so the
  // rows stay hidden there.
  weaponOnHit: true,
  // How a workshop item casts: the spell a scroll holds (`scrollSpell`) and
  // a spell row's "Used up when cast", "Bonus action" and "Attack bonus".
  // An older host drops them unread, so the controls stay hidden there.
  itemCastFields: true,
  // An item's "Runs as" in the workshop (`runsAs`): the published item the
  // engines run it as under its own name, which a copy starts with. An
  // older host drops it unread, so the field stays hidden there.
  itemRunsAs: true,
  // An item's "When used" in the workshop (`whenUsed`): what drinking,
  // eating or using it does, in the potions' words the engine runs. An
  // older host drops it unread, so the field stays hidden there.
  itemWhenUsed: true,
  // A workshop spell's area shape (spell block `areaShape`), which lays its
  // blast's template on the card and the board. An older host's spell schema
  // strips it unread, so the picker stays hidden there rather than lose the
  // shape the author chose on save.
  spellAreaShape: true,
  // The monster editor's ability fields beyond rounds (a bonus action, a
  // turn-tied or long-rest end, a shared limit, a second save, conditions
  // laid beside, a worse one past a margin, immunity after a success, an end
  // on damage), an attack's turn-tied or long-rest end and a regeneration
  // only while bloodied: a host whose block check predates them drops them
  // unread, so the fields stay hidden there.
  monsterAbilityTiming: true,
  // A player's character played by another player for a while (issue 997,
  // src/lib/lent-character-logic.ts): the sheet's `playedBy` and PATCH
  // /api/campaigns/[id]/sheets/[id]/played-by. An older host answers the
  // route with a 404 and never sends the field, so the picker and the
  // "playing as" choice are not drawn there.
  lentCharacters: true,
  // The "Plan" scope of Ask the GM (issue 1227): the ask route's `plan`
  // scope and its proposals, and the facts route's `secret`. An older host
  // refuses the scope and would store an approved secret as a fact the
  // party reads, so the chip stays hidden there.
  askPlan: true,
  // A player leaving a running table for good, or removed from it (issue
  // 997, src/lib/leave-table-logic.ts): DELETE /api/campaigns/[id]/members/me
  // and /members/[userId], and the characters of the departed in the Gone
  // list. An older host answers the routes with a 404 or a 405, so "Leave
  // this table" and "Remove from the table" are not drawn there.
  leaveTable: true,
  // The console's Buy or sell reading what bought goods no list has are and
  // a scroll's spell (issue 1317): purchase's tags and spell, which an older
  // host's purchase drops unread, so the fields are not drawn there.
  purchaseGoods: true,
  // The chasm, the unseen platform and wall and the two mirrors (docs/
  // mirror-canyon-audit-2026-12-13.md): brushes an older host refuses as no
  // brush at all, and a map's drop depth it drops unread, so neither is
  // drawn there.
  chasmTerrain: true,
  // The pit, and a map's moving parts (src/lib/battlemap/moving-parts.ts):
  // the maps route's and the map studio's `movingParts`, its `part` deeds and
  // POST /api/campaigns/[id]/battle-map/part. An older host refuses the brush
  // and the deeds and drops the list unread, so none of it is drawn there.
  movingParts: true,
  // The party stash in the Party panel (issue #1593): POST
  // /api/campaigns/[id]/party/stash. An older host answers it with a 404, and
  // its shared pack loses a wand's charges, so the row is not drawn there.
  partyStash: true,
  // A story plan that could not be written, said on the arc card (the
  // arc-run fixes): GET /api/campaigns/[id]/arc answers with `planning` and
  // `plotting`, and its POST takes {"action": "plan_next"}. An older host
  // reads that POST as "regenerate", which throws the arc away, so the card
  // offers "Plan the next act now" only on a host that says this.
  storyPlanStatus: true,
  // A split party put back together by whoever steers the story (arc run
  // 2026-12-26): POST /api/campaigns/[id]/party/gather. An older host
  // answers it with a 404, so the banner that offers it is not drawn there.
  partyGather: true,
  // Where the party is, corrected by whoever steers the story (issue 1630):
  // POST /api/campaigns/[id]/party/place. An older host answers it with a
  // 404, so the Map panel does not offer it there.
  placeCorrection: true,
  // The creators' tools: Adjust on an item or a spell (its data's `adjust`
  // and `adjustBase`, which an older host's save drops unread, so the picks
  // could not be taken off again), an entry's earlier versions
  // (/api/homebrew/[id]/versions), a prepared fight fitted to a party
  // (/dm/encounter-templates/[id]/fit) and a change described in words
  // (/dm/describe-change). An older host answers those with a 404.
  homebrewAdjust: true,
  homebrewVersions: true,
  // Workshop co-authors (/api/workshops/[id]/coauthors, /editing, the
  // invites route and ?workshop= on the shelf routes): an older host has
  // none, so the Co-authors button and the shared list stay hidden there.
  workshopCoauthors: true,
  // Proposals from a session that ended (/api/campaigns/[id]/world/
  // proposals): the World tab's "From play" list. An older host has no such
  // route, so the list stays hidden there.
  sessionProposals: true,
  fitEncounter: true,
  describeChange: true,
  // Paste a stat block (/api/homebrew/paste), where an entry came from
  // (`provenance` on a homebrew or bestiary entry's data, and its credit
  // and licence in the editors) and Word, Markdown, text and notes-archive
  // files through the adventure import (/api/pdf-imports/[id]/blocks). An
  // older host answers the routes with a 404 and drops the field unread.
  pasteStatBlock: true,
  entryProvenance: true,
  documentImport: true,
  // Files other tools write (5etools, Improved Initiative, Fight Club 5e,
  // Fantasy Statblocks) through the workshop's Import from a file, checked
  // by /api/workshops/import-file. An older host has no such route: the
  // button stays "Open a bundle" and takes bundles only.
  fileFormats: true,
  // show_handout's `world` (a WorldForge entry's ref), the server building
  // the players' words from the entry, and the handout's `body` the stage
  // shows. An older host drops `world` and refuses the call, so a page on
  // it offers no Show this now on a WorldForge entry.
  worldHandouts: true,
  // A WorldForge secret told to some characters only: `characters` and `tell`
  // on /world/secrets/[secretId]/reveal. An older host drops `characters`
  // unread and tells the WHOLE party, so the picker waits for this flag, and
  // for a host that has answered (SecretsView.tsx).
  secretToldTo: true,
  // `fromChapter` on a Timeline event. An older host drops it unread, so a
  // chapter kept as an event would be offered again for ever.
  chapterEvents: true,
  // The clock-to-calendar setting on /world/clock-years and a chapter's
  // clockInstant (src/lib/worldforge/chapter-dates.ts). An older host has
  // neither, so the Timeline's control for it waits for this flag.
  chapterDates: true,
  // How a side is led, as its author says (src/lib/dm/lead-ways-logic.ts):
  // `leadWays` on a Workshop monster's block and on a prepared fight's plan.
  // An older host drops both unread, so the pickers wait for this flag.
  leadWays: true,
  // Items an author places on a creature of a prepared fight (issue 1500,
  // magic items on enemies; src/lib/dm/placed-items-logic.ts): `items` on a
  // plan's per-creature override. An older host drops it unread, so the
  // picker waits for this flag.
  enemyItems: true,
  // Hidden things on the map (src/lib/dm/board-secrets.ts): the console's
  // "hidden" word on a fight's enemy lines, hidden props on a prepared map,
  // hidden pins on the region map. An older host reads "hidden" as part of
  // the monster's name and drops the props' and pins' flags unread, so the
  // controls and the help that names them stay hidden there.
  mapSecrets: true,
  // Suggest (issue 1410, /api/campaigns/[id]/suggest): moves chosen among the
  // Hand's cards on a player's turn, and drafts for the message box out of a
  // fight. An older host has no such route, so the Hand and the composer
  // leave the button out there.
  playerSuggest: true,
  // Built-in Kokoro in Admin > Speech: ttsProvider "builtin" and
  // /api/admin/kokoro. An older host refuses the provider and answers the
  // download with a 404, so the app leaves the choice out there.
  builtinKokoro: true,
  // Secrets and clues, progress clocks and the Next session page
  // (/api/campaigns/[id]/dm/clues, /dm/clocks, /dm/next-session, and the
  // Storyboard's clue and clock cards). An older host has none of those
  // routes, so the panels, the Story tab's Secrets and Clocks and the link
  // to the page stay hidden there.
  storyPrep: true,
  // Lore keys (src/lib/dm/lore-keys-logic.ts): a lore entry's other names and
  // its priority, saved by the lore routes, and "What the storyteller sees"
  // (/lore/preview). An older host drops the fields unread and has no
  // preview route, so the editor leaves both out there.
  loreKeys: true,
  // "View as a player" (/world/player-view, /lore?as=player,
  // /overworld?as=player) and a place hidden from the players' map until the
  // party gets there (the overworld route's placeHidden). An older host
  // answers the views with the GM's own and drops the mark unread.
  playerView: true,
  // Earlier versions of a lore entry, a WorldForge entry, a prepared fight
  // and a Storyboard card (/api/campaigns/[id]/versions), and the workshop's
  // safety copies (/api/workshops/[id]/snapshots). An older host has neither
  // route.
  recordVersions: true,
  // A GM's own starters (/api/starters): Save as a starter beside the
  // ready-made ones, and their "Yours" rows. An older host has no route, so
  // the picker shows the ready-made ones alone there.
  savedStarters: true,
  // Roll tables that roll others a number of times, refuse a loop at save,
  // and roll [[dice]] in a row; the spreadsheet reader fills the rows box.
  // An older host would save "(1d4 times)" as part of a table's name, so
  // the count picker and the spreadsheet button wait for this flag.
  tableRepeats: true,
  // [[dice]] in lore kept at a table (/api/campaigns/[id]/lore/[entryId]/roll).
  // An older host has no route, so the GM's tap only tries the roll there.
  loreDice: true,
  // The plugin browser's tags, kinds, licences, sizes and detail view, from
  // the optional fields a registry index may carry (docs/worlds.md).
  registryDetails: true,
  // The living world: what has happened to places (/api/campaigns/[id]/places),
  // word around town (/api/campaigns/[id]/news) and a clock's place effect.
  // An older host has none of those routes, so the place states, the News
  // section, an NPC's Lately and the clock form's place pick stay hidden.
  livingWorld: true,
  // Faction ranks and gods (src/lib/dm/faction-ranks-logic.ts): a faction's
  // kind, ranks and values on the faction routes, a god's per-worshipper
  // favour, /api/campaigns/[id]/factions/patron, and a shop's rankStock. An
  // older host stores none of them, so the ranks editor, the god pick, the
  // sheet's Faith row and the Market's rank goods stay hidden there.
  factionRanks: true,
  // A bestiary block's phases and regional effects (src/lib/bestiary/
  // phase-logic.ts, regional-logic.ts): an older host's block check drops
  // both fields unread, so the monster editor leaves their groups out there.
  bossPhases: true,
  // The transcript view and the export dialog (the notes and recordings
  // wave): Story > Transcript reads /transcript and corrects its lines, and
  // Export story opens a dialog that starts /export/jobs with Markdown, PDF
  // and its section checklist. An older host has neither route, so the app
  // leaves the tab out and keeps the three-format menu there.
  transcriptView: true,
  // Add a session (/api/campaigns/[id]/session-uploads, src/lib/session-upload):
  // a session played elsewhere recorded in the page, uploaded or pasted,
  // transcribed and written into the story in the background. An older
  // host has no such route, so the table leaves the button and the "Add
  // your first session" empty state out there.
  sessionUpload: true,
  // "Paint from this entry" in the table's Lore panel: WorldForge's Paint
  // jobs on a lore entry, painted from the entry's open words in the table's
  // scene look, its :::secret passages left out. An older host painted the
  // whole body, secrets and all, so the button is left out there.
  lorePictures: true,
  // "Paint from this entry" on a Codex person or place with no picture:
  // world/ai's paint with from "codex", painted from what the party may read
  // of them. An older host refuses the field, so the button is left out.
  codexPictures: true,
  // Tallies on the character sheet and the Party tab
  // (/api/campaigns/[id]/tallies): damage, final blows, healing, crits and
  // the rest, counted from the record. An older host has no such route.
  characterTallies: true,
  // Telling voices apart in a one-microphone session (src/lib/speaker-separation):
  // an upload's voices, their samples (/session-uploads/[id]/voices/[n]),
  // naming them (PATCH voices, POST write), the voice print a member keeps
  // (/api/campaigns/[id]/voice-print) and Admin > Speech's "voices" model.
  // An older host has none of these, so the upload screen, the table's
  // settings and the admin card leave them out there.
  speakerSeparation: true,
  // Who did it (src/lib/world/place-credit-logic.ts): `cause` on the place
  // route, `fellBy` on the faction route, the characters /places lists for
  // the pick, and faction_note's place fields in the console. An older host
  // reads none of them, so the "Who did it" picks stay hidden there.
  placeCredit: true,
  // A god's favour, rank and gifts are sent to its worshipper's own player
  // and the GM alone, and `faithful` on /factions names who worships whom.
  // An older host shows them to the whole table, so the line that says only
  // you see this stays off there.
  privateFavour: true,
  // A faction or god the party has not heard of yet (src/lib/dm/
  // factions-heard.ts): `hidden` on the faction routes. An older host drops
  // the field and shows every row to every player, so the mark is not
  // offered there.
  hiddenFactions: true,
  // A lore entry about a god made the god itself (world/entities/[ref]/god,
  // src/lib/db/lore-god.ts). An older host has no such route, so the button
  // is not shown there.
  godFromLore: true,
  // How to say an entry's name (`say` on a WorldForge entry, src/lib/
  // worldforge/say.ts). An older host drops the field unread, so the
  // editor leaves its input out there.
  entrySay: true,
  // "The party knows this" on a WorldForge link (WorldLink.partyKnows) and
  // the web of what the party knows drawn from it (src/lib/worldforge/
  // party-web.ts). An older host drops the mark unread, so the tick and the
  // switch on the Web view are left out there.
  partyWeb: true,
  // The web of what the party knows as every seat's own view, Story > Web
  // (/world/party-web, src/app/campaigns/[campaignId]/PartyWebPanel.tsx). An
  // older host has no such route, so the section is left out there.
  partyWebView: true,
  // A faction's or a culture's usual company (`company` on a WorldForge
  // entry, src/lib/worldforge/company.ts) and a prepared fight's "Fill from
  // faction" (/dm/encounter-templates/company). An older host drops the
  // field unread and has no such route, so neither is shown there.
  usualCompany: true,
  // Which faction is in a fight (src/lib/dm/fight-prep-logic.ts): "How they
  // fight" on a faction's or a culture's entry (`tactics`) and whose fight
  // a prepared fight is (`source` in its plan). An older host drops both
  // unread, so the field and the line under "Fill from faction" are left
  // out there.
  factionFights: true,
  // A faction's or a culture's own leader and nerve answers (`leadWays` on
  // its entry, src/lib/worldforge/company.ts). An older host drops them
  // unread, so the pickers on its page wait for this flag.
  factionLeadWays: true,
  // Two ties between groups that the game reads (the factions design, step
  // 1): a group serves another, one of them first, or is a member of one.
  // The Factions shelf is drawn as a tree by who serves whom first, and a
  // group with no fighting style of its own takes the one of the group it
  // serves (src/lib/worldforge/group-ties.ts). An older host reads a link's
  // "served first" mark as nothing and sends no tree, so the shelf stays a
  // list there and the mark is not offered.
  groupTies: true,
  // Someone's cultures and a Cast member's homeland (the factions design,
  // step 5): links worded "culture is" and "homeland is", a "first" mark on
  // a culture tie as on "serves" (src/lib/worldforge/culture-ties.ts), and
  // "subject of" worked out on a Cast member's entry (src/lib/world/
  // subject-logic.ts). An older host drops the mark on a culture tie
  // unread, so it is not offered there.
  cultureTies: true,
  // A tie that has ended (src/lib/worldforge/formerly.ts): the link's words
  // opened by "formerly", with the years it held and a note (`past` on the
  // link). An older host keeps the words and drops the years and the note
  // unread, so the editor's "This has ended" waits for this flag.
  pastTies: true,
  // How groups stand with one another and where one is outlawed (the
  // factions design, step 3; src/lib/world/standing-logic.ts, outlaw-
  // logic.ts): "allied with" and "enemy of" between two groups are ties the
  // game reads, a new one ends the older, and "outlawed in" and "welcome
  // in" say so for one land. An older host reads all four as plain words,
  // so the editor says what they do, and ends the older tie, only here.
  groupStandings: true,
  // A faction's reach (the factions design, step 4): how far it reaches,
  // set on the faction routes and read with its power. An older host drops
  // the field, so the picker is not offered there.
  factionReach: true,
  // The songs in the admin's Sound library, named and put in order
  // (/api/admin/ambience/songs, issue 1683). An older host has no such route,
  // so the list is left out there.
  librarySongs: true,
  // Take out of the fight and its Undo (/encounter/take-out,
  // src/lib/dm/fight-removal.ts), with the creatures that can be put back in
  // the fight's `takenOut`. An older host has no such route, so its entries
  // in the tracker and on the tokens are left out there.
  takeOutOfFight: true,
  // A "Something hidden" Storyboard card that uses a WorldForge secret
  // (src/lib/db/card-secrets.ts): `secrets` in the board's inventory and
  // `secretId` in a card's links. An older host sends no secrets and drops
  // the link, so the card's editor leaves the pick out there.
  cardSecrets: true,
  // The forge's interview (src/lib/worldforge/interview.ts): the `interview`
  // and `forge_interview` tools of /world/ai. An older host answers them
  // with a 400, so the forge shows only its notes box there.
  forgeInterview: true,
  // How the interviewer asks (INTERVIEW_STYLES): `style` and `custom` on the
  // `interview` tool. An older host drops both and asks plainly, so the
  // picker is left out there.
  interviewStyles: true,
  // Kingdoms on the region map (src/lib/overworld/kingdoms.ts, issue 1590):
  // `kingdom`, `dropKingdom`, `kingdomStrokes` and `kingdomGrid` on the
  // overworld route. An older host drops them unread, so the tool is not
  // offered there.
  kingdoms: true,
  // Who rules a kingdom (the factions design, step 2): `kingdomRuler` on the
  // overworld route, and `ruler` and `rulerName` on each kingdom it answers.
  // An older host drops the first unread, so the picker is not offered there.
  kingdomRulers: true,
  // A long text read a part at a time, and notes on entries the world has
  // (src/lib/worldforge/forge-reading.ts): `reading` on the forge's tools and
  // `notes` on its apply. An older host drops both, so the page sends it one
  // text of at most 20,000 characters, as it always did.
  forgeReading: true,
  // The campaign as data in the story export ("json" on /export and
  // /export/jobs, src/lib/export/campaign-data.ts). An older host refuses the
  // format, so the dialog leaves it out there.
  campaignData: true,
  // World Health findings left alone (src/lib/worldforge/silence.ts):
  // `silences` in the world's document. An older host's document has none and
  // drops the rows unread, so "Leave it" is offered only with this.
  healthSilences: true,
  // Ask helps with building (src/lib/worldforge/ask-build.ts): `build` on
  // the `ask` tool of /world/ai. An older host drops it and answers as it
  // always did, with no suggestions, so the choice is not offered there.
  askBuild: true,
  // "Base AC while unarmoured" on a workshop item (item-data.ts
  // normalizeEffects, ac_base). An older host drops the effect as it saves
  // the item, so the editor does not offer it there.
  itemBaseAc: true,
  // A Flame Tongue is lit and put out by its command word (use_item,
  // kindle-item.ts). An older host's blade always burns and use_item refuses
  // it, so the Hand deals no "Light" card there.
  kindledWeapons: true,
  // When a rest ends (take_rest `until`, rest-plan.ts). An older host drops
  // the field unread and rests from the hour it is, so the GM's Rest form
  // leaves "Rest until" out there.
  restUntil: true,
  // A quest keeps the coin promised for it and pays it once, to every hero:
  // `reward` and `pay` on a quest's POST and PATCH (quest-reward-logic.ts). An
  // older host drops both unread, so the log offers neither there.
  questPay: true,
  // A pet or a steed named by its player (PATCH /sheet/pet,
  // src/lib/dm/pet-name.ts). An older host has no such route, so a party
  // card's menu leaves "Rename" out there.
  petNames: true,
  // A familiar, a companion or a drake has a token of its own: the view's
  // `pets` says where its player may send it, and the move route takes `pet`
  // (src/lib/dm/pet-walk.ts).
  petTokens: true,
} as const;
export type ServerFeatures = { [K in keyof typeof SERVER_FEATURES]: boolean };

export const PROBE_TIMEOUT_MS = 2_500;

// The short name of whatever writes the story: the local tag, the custom
// endpoint's model, or the connected agent's id.
export function storyModelName(
  settings: Pick<StorySettings, "textProvider" | "localTextModel" | "customModel">,
): string {
  const raw =
    settings.textProvider === "local"
      ? settings.localTextModel
      : settings.textProvider === "harness"
        ? settings.textProvider
        : settings.customModel;
  return (raw || "").trim().split("/").pop() || "";
}
// Long enough that a polling UI costs one upstream request per backend per
// half minute, short enough that starting llama-server shows up promptly.
export const PROBE_CACHE_MS = 30_000;

export function probeCacheFresh(probedAt: number, now: number): boolean {
  return now - probedAt < PROBE_CACHE_MS;
}

// "Configured" means the DM path would actually dial something: an explicit
// "none" and a missing URL or model both mean the first turn cannot work.
export function storyConfigured(
  settings: Pick<StorySettings, "textProvider" | "localTextModel" | "customBaseUrl" | "customModel">,
): boolean {
  if (settings.textProvider === "none") {
    return false;
  }
  if (settings.textProvider === "local") {
    return Boolean(settings.localTextModel.trim());
  }
  // The agent program is configured in its own admin section; whether it is
  // installed and signed in is the reachability half (harnessReady).
  if (settings.textProvider === "harness") {
    return true;
  }
  return Boolean(settings.customBaseUrl.trim() && settings.customModel.trim());
}

// An empty utilityModel means "off" by design (everything runs on the story
// model), so the model name is the whole configuration signal.
export function utilityConfigured(settings: Pick<StorySettings, "utilityModel">): boolean {
  return Boolean(settings.utilityModel.trim());
}

// Images follow the same rule as speech: the key-gated OpenAI backend needs
// its key and its model (openAiReady, src/lib/openai-images.ts), and a
// self-hosted backend counts when the admin or env named a URL for it or
// when something answers at the shipped default. A bare default with
// nothing listening is the "no image AI on this server" case that every
// upload-or-paint control needs to know about, so that it can offer the
// upload alone instead of a paint button that fails. ComfyUI also needs a
// model or checkpoint picked (comfyPicked): none is named in code, so
// without one it paints nothing however well it answers.
export function imagesConfigured(
  backend: string,
  openAiReady: boolean,
  explicitUrl: string,
  defaultReachable: boolean,
  comfyPicked = true,
): boolean {
  if (backend === "openai") {
    return openAiReady;
  }
  // The agent program's own pictures: ready means seen working here.
  if (backend === "harness") {
    return harnessImagesReady();
  }
  const there = Boolean(explicitUrl.trim()) || defaultReachable;
  return backend === "comfyui" ? there && comfyPicked : there;
}

// Where a cheap liveness GET goes for the image backend. ComfyUI exposes
// /system_stats; the bundled FLUX workers share one /health. OpenAI is
// key-gated and never probed.
export function imagesProbeUrl(backend: string, comfyBaseUrl: string, fluxWorkerUrl: string): string {
  if (backend === "comfyui") {
    return `${comfyBaseUrl.replace(/\/+$/, "")}/system_stats`;
  }
  if (backend === "mflux-hs" || backend === "sdnq-hs") {
    return `${fluxWorkerUrl.replace(/\/+$/, "")}/health`;
  }
  return "";
}

// TTS counts as configured when the admin or env named a Kokoro URL, or when
// something answers at the shipped default; a bare default with nothing
// listening is the "no AI on this server" case the creator needs to know.
export function speechConfigured(explicitUrl: string, defaultReachable: boolean): boolean {
  return Boolean(explicitUrl.trim()) || defaultReachable;
}

// Where a cheap liveness GET goes for the story backend. Ollama has no
// OpenAI-style /models, so the local provider probes its native tag list.
export function storyProbeUrl(
  settings: Pick<StorySettings, "textProvider" | "customBaseUrl">,
  ollamaBaseUrl: string,
): string {
  if (settings.textProvider === "none" || settings.textProvider === "harness") {
    return "";
  }
  if (settings.textProvider === "local") {
    return `${ollamaBaseUrl.replace(/\/+$/, "")}/api/tags`;
  }
  const base = settings.customBaseUrl.trim().replace(/\/+$/, "");
  if (!base) {
    return "";
  }
  // Same URL forgiveness as customChatEndpoint: a bare host, a /v1 base, or
  // anything in between all land on the models listing.
  return `${versionedRoot(base)}/models`;
}

// The bearer the story probe sends. Key-gated servers (llama.cpp with --api-key,
// OpenRouter, any proxy) answer /models with 401 to an anonymous GET, which
// used to read as "backend down" in the creator while turns worked fine. Same
// precedence as the request-time fallback in model-client.ts, and only ever
// for the server's own configured backend, so the key goes nowhere else.
export function storyProbeHeaders(
  settings: Pick<StorySettings, "textProvider" | "customBaseUrl">,
  keys: { configured: string; openaiCompat: string; openRouter: string },
): Record<string, string> {
  if (settings.textProvider === "none" || settings.textProvider === "local" || settings.textProvider === "harness") {
    return {};
  }
  const isOpenRouter = endpointKind(settings.customBaseUrl) === "openrouter";
  const key = (keys.configured || (isOpenRouter ? keys.openRouter : keys.openaiCompat) || "").trim();
  return key ? { Authorization: `Bearer ${key}` } : {};
}

export function ttsProbeUrl(kokoroBaseUrl: string): string {
  return `${kokoroBaseUrl.replace(/\/+$/, "")}/health`;
}

// Where a liveness GET goes for the narration backend. Kokoro-FastAPI has
// /health beside its /v1; an OpenAI-kind server is asked for its model list,
// which every one of them serves. OpenAI itself is key-gated and not probed.
export function speechProbeUrl(backend: Pick<TtsBackend, "provider" | "v1" | "builtin">): string {
  if (backend.builtin || backend.provider === "off" || isOpenAiHost(backend.v1)) {
    return "";
  }
  return backend.provider === "kokoro" ? ttsProbeUrl(backend.v1.replace(/\/v\d+$/, "")) : `${backend.v1}/models`;
}

// "local" for this machine and private networks, else the host's name.
export function backendPlace(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return "local";
  }
  const privateV4 = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  const privateV6 = host === "::1" || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host);
  const localName = host === "localhost" || !host.includes(".") || /\.(local|lan|internal|home|localdomain)$/.test(host);
  return privateV4 || privateV6 || localName ? "local" : host;
}

function sttCapability(backend: SttBackend): Capabilities["stt"] {
  return { configured: backend !== "none", backend, wantsWav: sttWantsWav(backend) };
}

// The Whisper service is OpenAI-shaped and answers a model list.
export function sttProbeUrl(sttBaseUrl: string): string {
  return `${versionedRoot(sttBaseUrl)}/models`;
}

type ProbeEntry = { probedAt: number; reachable: boolean };

declare global {
  var __odmCapabilityProbes: Map<string, ProbeEntry> | undefined;
  var __odmCapabilityProbesInFlight: Map<string, Promise<boolean>> | undefined;
}

// Addresses come from the admin panel and the environment, so the set is
// small, but each edit adds one; past this many the oldest are forgotten.
const PROBE_STORE_MAX = 64;

function probeStore(): Map<string, ProbeEntry> {
  if (!globalThis.__odmCapabilityProbes) {
    globalThis.__odmCapabilityProbes = new Map();
  }
  return globalThis.__odmCapabilityProbes;
}

function probesInFlight(): Map<string, Promise<boolean>> {
  return (globalThis.__odmCapabilityProbesInFlight ??= new Map());
}

function rememberProbe(url: string, entry: ProbeEntry) {
  const store = probeStore();
  store.delete(url);
  store.set(url, entry);
  while (store.size > PROBE_STORE_MAX) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
}

// A failed probe is an answer, never an error: the UI polls this, and a dead
// backend must cost one timeout per cache window, not one per poll. Callers
// that arrive while the same address is already being asked share that one
// request instead of each dialling a cold backend (several tabs opening the
// admin panel at once).
//
// `answered` says which statuses count as up; by default only a 2xx. A
// speech server that keeps no model list answers its probe 404 and is up
// (issue 1434), so its probe passes its own, and is remembered apart from a
// storyteller asked the same address.
export async function probeReachable(
  url: string,
  now = Date.now(),
  headers: Record<string, string> = {},
  answered?: (status: number) => boolean,
): Promise<boolean> {
  if (!url) {
    return false;
  }
  const key = answered ? `${url}#answers` : url;
  const cached = probeStore().get(key);
  if (cached && probeCacheFresh(cached.probedAt, now)) {
    return cached.reachable;
  }
  const pending = probesInFlight().get(key);
  if (pending) {
    return pending;
  }
  const probe = (async () => {
    let reachable = false;
    try {
      const response = await fetch(url, {
        cache: "no-store",
        headers,
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      reachable = answered ? answered(response.status) : response.ok;
      // Only the status matters; the body is not left to the collector.
      await response.body?.cancel().catch(() => undefined);
    } catch {
      reachable = false;
    }
    rememberProbe(key, { probedAt: now, reachable });
    return reachable;
  })().finally(() => {
    probesInFlight().delete(key);
  });
  probesInFlight().set(key, probe);
  return probe;
}

// The producer-side question every portrait and map enqueue asks before it
// promises a picture: can this campaign's backend paint right now? Without
// settings it is asked of the server's default (portraits, covers). Only the
// image backend is probed, never the whole capabilities snapshot: a DM turn
// asks this before handling its location calls, and the story, speech and
// dictation probes it has no use for could hold the turn for seconds. The
// probe is cached for the same window as the endpoint, so a burst of
// character creations costs one probe, not one per character.
export async function imagesAvailable(
  settings?: Pick<StorySettings, "imageBackend" | "customBaseUrl" | "customApiKey"> &
    Partial<Pick<StorySettings, "comfyUrl" | "comfyCheckpoint">>,
): Promise<boolean> {
  const campaign = settings ?? configuredDefaultStorySettings();
  // The OpenAI backend is key-gated: a campaign holding its own key, or
  // lending its OpenAI text model's, answers for itself, and with neither
  // (or no model picked) it cannot paint whatever the server's default is.
  if (campaign.imageBackend === "openai") {
    return openAiImagesConfigured(campaign);
  }
  // The agent program's pictures: its readiness is the agent's own
  // (installed, switched on, a test picture seen here).
  if (campaign.imageBackend === "harness") {
    return harnessImagesReady();
  }
  const cfg = getGlobalConfig();
  if (campaign.imageBackend === "comfyui") {
    // A ComfyUI campaign paints with its own checkpoint (or the catalog
    // model chosen for every campaign); with neither, nothing is painted
    // wherever ComfyUI runs.
    if (!comfyModelPicked(campaign.comfyCheckpoint)) {
      return false;
    }
    // It paints at its own address (generateStoryImage), which is the
    // admin's, copied in when the campaign was made. An address the admin or
    // env still names asked for pictures by name (imagesConfigured): its
    // failures are worth showing, so it is not second-guessed. Any other
    // address, the shipped default or one the admin has since changed or
    // cleared, counts only if something answers there.
    const named = trimSlashes(configValue(cfg.images.comfyUrl, "COMFYUI_URL"));
    const own = trimSlashes(campaign.comfyUrl ?? "") || named || "http://127.0.0.1:8188";
    if (named && own === named) {
      return true;
    }
    return probeReachable(imagesProbeUrl("comfyui", own, ""));
  }
  if (campaign.imageBackend === "mflux-hs" || campaign.imageBackend === "sdnq-hs") {
    const named = serverEnv("FLUX_WORKER_URL").trim();
    return Boolean(named) || probeReachable(imagesProbeUrl(campaign.imageBackend, "", "http://127.0.0.1:7869"));
  }
  return false;
}

function trimSlashes(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

// Whether a new table's narration switch starts on: the server has a speech
// engine switched on and, for a server of its own, named or answering (the
// new-campaign dialog's rule, from /api/capabilities). The API's bare create
// and Quick start took the schema default instead, so a text-only server's
// first table opened saying "Narration on" over a note that the server had
// none (issue 275). Off is known without a probe.
export async function narrationAvailable(): Promise<boolean> {
  if (ttsBackend().provider === "off") {
    return false;
  }
  try {
    return (await capabilitiesSnapshot()).tts.configured;
  } catch {
    return true;
  }
}

// Whether the chosen agent program is installed, allowed to run here and
// signed in. Uses the cached probe (five minutes), so a polling UI never
// starts the program itself.
export async function harnessReady(): Promise<boolean> {
  const config = harnessConfig();
  if (!isHarnessId(config.id)) {
    return false;
  }
  try {
    const status = await probeHarness(config.id);
    return status.installed && status.availability === "ok" && status.auth.state !== "signed-out";
  } catch {
    return false;
  }
}

// Whether a table may be handed to the AI at all: the storyteller the DM
// path would dial is configured (the same answer the creator reads from
// /api/capabilities, so the two never disagree). A storyteller that is down
// still counts: an outage is not a missing setup. A snapshot that fails for
// its own reasons answers yes, so a broken probe never stops a table from
// being made; it is the positive "nothing is set up" that refuses.
export const NO_STORYTELLER_MESSAGE =
  "This server has no AI storyteller set up, so the AI cannot run this table. Choose a human Game Master, or set up a text model in Admin first.";

export async function storytellerConfigured(): Promise<boolean> {
  try {
    return (await capabilitiesSnapshot()).story.configured;
  } catch {
    return true;
  }
}

export async function capabilitiesSnapshot(): Promise<Capabilities> {
  const settings = configuredDefaultStorySettings();
  const cfg = getGlobalConfig();
  const configured = storyConfigured(settings);
  // A storyteller with its address and no model runs the one chat model its
  // server lists (soleListedModel, src/lib/model-registry/discovery.ts), so
  // it is probed as well, and counts as configured once that server answers
  // with exactly one.
  const blankModel =
    !configured &&
    ((settings.textProvider === "custom" && settings.customBaseUrl.trim() !== "") || settings.textProvider === "local");
  const storyHeaders = storyProbeHeaders(settings, {
    configured: cfg.text.customApiKey,
    openaiCompat: serverEnv("OPENAI_COMPAT_API_KEY"),
    openRouter: serverEnv("OPENROUTER_API_KEY"),
  });
  const ollamaBase = serverEnv("OLLAMA_BASE_URL", "http://127.0.0.1:11434");
  const speech = ttsBackend();
  const comfyBase = configValue(cfg.images.comfyUrl, "COMFYUI_URL", "http://127.0.0.1:8188");
  const fluxBase = serverEnv("FLUX_WORKER_URL", "http://127.0.0.1:7869");
  const sttBase = configValue(cfg.speech.sttUrl, "STT_URL", "http://127.0.0.1:8870");
  const [storyReachable, ttsReachable, imagesReachable, sttReachable] = await Promise.all([
    settings.textProvider === "harness"
      ? harnessReady()
      : configured || blankModel
      ? probeReachable(storyProbeUrl(settings, ollamaBase), Date.now(), storyHeaders)
      : Promise.resolve(false),
    speech.builtin
      ? kokoroInstalled()
      : probeReachable(
          speechProbeUrl(speech),
          Date.now(),
          speech.apiKey ? { Authorization: `Bearer ${speech.apiKey}` } : {},
          speech.provider === "openai" ? speechServerAnswered : undefined,
        ),
    probeReachable(imagesProbeUrl(settings.imageBackend, comfyBase, fluxBase)),
    whisperSwitchedOff(sttBase) ? Promise.resolve(false) : probeReachable(sttProbeUrl(sttBase)),
  ]);
  const soleStoryModel =
    blankModel && storyReachable
      ? await soleListedModel(
          settings.textProvider === "local"
            ? { provider: "local", baseUrl: ollamaBase }
            : { provider: "custom", baseUrl: settings.customBaseUrl.trim(), apiKey: (storyHeaders.Authorization ?? "").replace(/^Bearer /, "") },
        )
      : "";
  const storyReady = configured || Boolean(soleStoryModel);
  const voice = voiceConfig();
  // Asked of the backend's own resolver rather than re-listed here, so the
  // key a table lends from its OpenAI text model counts the same way at the
  // creator as it does at render time (src/lib/openai-images.ts).
  const openAiImagesReady = openAiImagesConfigured();
  const explicitImageUrl =
    settings.imageBackend === "comfyui"
      ? configValue(cfg.images.comfyUrl, "COMFYUI_URL")
      : serverEnv("FLUX_WORKER_URL");
  const comfyPicked = comfyModelPicked(settings.comfyCheckpoint);
  const comfyThere = settings.imageBackend === "comfyui" && (Boolean(explicitImageUrl.trim()) || imagesReachable);
  // An OpenAI-kind narration server's model: picked, TTS_MODEL, or the only
  // one a server of the host's own lists. Asked of such a server only while
  // its probe (the same model list) answers, so one that is down costs
  // nothing here.
  const speechModel =
    speech.provider === "openai" && (isOpenAiHost(speech.v1) || ttsReachable) ? await narrationModel(speech) : speech.model;
  const narrationNeedsModel =
    speech.provider === "openai" && !speechModel && (isOpenAiHost(speech.v1) ? speech.apiKey !== "" : ttsReachable);

  const dictation = await sttInputs(async () => sttReachable);

  return {
    language: cfg.serverLanguage,
    story: {
      configured: storyReady,
      reachable: storyReachable,
      // The HTTP probe does not test the separate sign-in/agent path.
      backendProbe: storyReady && (settings.textProvider === "local" || settings.textProvider === "custom"),
      model: storyReady ? storyModelName(configured ? settings : { ...settings, customModel: soleStoryModel, localTextModel: soleStoryModel }) : "",
    },
    utility: { configured: utilityConfigured(settings) },
    images: {
      configured: imagesConfigured(
        settings.imageBackend,
        openAiImagesReady,
        explicitImageUrl,
        imagesReachable,
        comfyPicked,
      ),
      reachable:
        settings.imageBackend === "openai"
          ? openAiImagesReady
          : settings.imageBackend === "harness"
            ? harnessImagesReady()
            : imagesReachable,
      backend: settings.imageBackend,
      openaiPlace: backendPlace(configValue(cfg.images.openaiBaseUrl, "OPENAI_IMAGE_BASE_URL", "https://api.openai.com/v1")),
      needsModel: settings.imageBackend === "openai" ? openAiImagesNeedModel() : comfyThere && !comfyPicked,
    },
    tts: {
      // Off is off. An OpenAI-kind server with no model it can be asked for
      // reads nothing aloud. OpenAI itself is ready when it has a key, like
      // the image backend; a server with an address counts as configured
      // when the admin or env named it, or when the default one answers.
      ...(speech.builtin ? { builtin: true } : {}),
      configured: speech.builtin ? ttsReachable :
        speech.provider === "off" || (speech.provider === "openai" && !speechModel)
          ? false
          : isOpenAiHost(speech.v1)
            ? speech.apiKey !== ""
            : speechConfigured(
                speech.provider === "openai"
                  ? configValue(cfg.speech.ttsBaseUrl, "TTS_BASE_URL")
                  : configValue(cfg.speech.kokoroUrl, "KOKORO_URL"),
                ttsReachable,
              ),
      reachable: speech.provider !== "off" && (isOpenAiHost(speech.v1) ? speech.apiKey !== "" : ttsReachable),
      provider: speech.provider,
      place: backendPlace(speech.v1),
      needsModel: narrationNeedsModel,
    },
    // Whisper (an explicit URL, or the default address answering) with its
    // model, then the built-in engine, then an OpenAI key with its model:
    // see src/lib/stt-logic.ts. The probe above is the one sttInputs asks.
    stt: sttCapability(pickSttBackend(dictation)),
    // The voice-chat transcript writes only to a Whisper service the admin
    // or STT_URL named, with its model (src/lib/stt.ts sttAvailable), read
    // from the same probe-gated inputs, so a named box that does not answer
    // costs nothing here.
    voice: { enabled: voice.enabled, mode: voice.mode, transcribes: Boolean(dictation.explicitWhisperUrl && dictation.whisperModel) },
    features: { ...SERVER_FEATURES },
  };
}
