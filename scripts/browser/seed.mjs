// The world the browser scenarios open: one table in a fight on a painted
// board with a full chronicle, a quiet table out of combat, two campaigns
// still in their lobbies (one with an imported story arc), library
// characters, and a lead with a password. Writes the database, its key and the ids the scenarios
// need into the folder given, then exits (enforce-world cleans its own
// scratch folder on the way out).
//
//   node scripts/browser/seed.mjs <out-dir>
import fs from "node:fs";
import path from "node:path";
import { openWorld } from "../lib/enforce-world.mjs";
import { combatKit } from "../lib/enforce-combat.mjs";

const out = process.argv[2];
if (!out) {
  throw new Error("seed.mjs needs the folder to write into");
}
fs.mkdirSync(out, { recursive: true });

const PASSWORD = "Browser-2026-pass";
const TITLE = "Regression Table";
const LOBBY_TITLE = "Regression Lobby";

const world = await openWorld({ campaign: { title: TITLE }, gameSettings: { ttsEnabled: true } });
const kit = await combatKit(world);
const { getDatabase } = await import("../../src/lib/db/core.ts");
const campaigns = await import("../../src/lib/db/campaigns.ts");
const messages = await import("../../src/lib/db/messages.ts");
const { setUserAdmin, setUserPassword } = await import("../../src/lib/db/users.ts");
const { hashPassword } = await import("../../src/lib/auth.ts");
const { LEAD_NOTE_PREFIX } = await import("../../src/lib/campaign-types.ts");

const tavi = world.addHero({
  user: world.owner,
  name: "Tavi Lockwhisper",
  class: "rogue",
  level: 3,
  abilities: { str: 10, dex: 16 },
  proficiencies: { saves: ["dex", "int"], skills: ["stealth"], expertise: [], languages: ["Common"], tools: [], armor: ["light"], weapons: ["simple", "martial"] },
  equipment: [
    { name: "Rapier", qty: 1, equipped: true },
    { name: "Dagger", qty: 2, equipped: true },
    { name: "Leather", qty: 1, equipped: true },
  ],
});

// The story so far, enough to fill the chronicle's window, ending on the
// two entries the chronicle scenario reads whole: a long system line (a
// lead's direction, the prefix the transcript draws as a card) and a
// three-paragraph passage with emphasis and a question at its end.
const say = (content, extra = {}) => {
  const seq = campaigns.allocateSeq(world.campaignId);
  return messages.insertCampaignMessage({ campaignId: world.campaignId, seq, ...extra, content });
};
for (let index = 1; index <= 44; index += 1) {
  if (index % 3 === 0) {
    say(`Line ${index}: Tavi keeps low and watches the door.`, { authorType: "player", userId: world.owner.id, characterId: tavi.id });
  } else {
    say(`Passage ${index}. The rain drums on the slate roof of the old mill while the goblins argue in the yard below. Lantern light spills across the wet stones, and somewhere a chain rattles against a post as the wind turns.`, { authorType: "dm", speech: [] });
  }
}
// Table talk put to the DM and its out-of-character answer (PR 314): the
// chronicle reads the answer as a line, never as a passage.
const oocQuestion = "@GM can Tavi see the dog from the east wall?";
const oocAnswer = "Not from there: the dog sleeps under the cart, out of sight until you round the corner.";
say(`(ooc) ${oocQuestion}`, { authorType: "player", userId: world.owner.id, characterId: tavi.id });
say(`(ooc) ${oocAnswer}`, { authorType: "dm", speech: [] });
const systemLine =
  "Keep to the shadows along the east wall, wait for the second goblin to turn his back, and only then go for the lantern. If the dog wakes, we scatter and meet at the ford before dawn.";
say(`${LEAD_NOTE_PREFIX}${systemLine}`, { authorType: "system" });
const paragraphs = [
  "The *bolt* dies against wet salt and the yard goes quiet, the kind of quiet that has teeth in it.",
  "The nearer goblin lowers his torch. His eyes find the shadow you are standing in and stay there a moment too long.",
  "_What_ do you do?",
];
say(paragraphs.join("\n\n"), { authorType: "dm", speech: [] });

// A second hero at the table, the player's, so the travel formation has an
// order to arrange (issue 230).
const player = world.addUser("player");
const bree = world.addHero({
  user: player,
  name: "Bree Underbough",
  class: "fighter",
  level: 3,
  abilities: { str: 16, con: 14 },
  proficiencies: { saves: ["str", "con"], skills: ["athletics"], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});
// A character in the lead's library, for the build editor (issue 229).
const { createCharacter } = await import("../../src/lib/db/characters.ts");
const LIBRARY_NAME = "Brann Stoutheart";
const brann = createCharacter(world.owner.id, 3, {
  name: LIBRARY_NAME,
  race: "human",
  class: "fighter",
  subclass: "Champion",
  background: "soldier",
  alignment: "LN",
  abilities: { str: 16, dex: 12, con: 15, int: 10, wis: 12, cha: 9 },
  maxHp: 28,
  ac: 16,
  acOverride: false,
  speed: 30,
  hitDice: { die: "d10", total: 3, spent: 0 },
  proficiencies: {
    saves: ["str", "con"],
    skills: ["athletics", "intimidation", "perception", "survival"],
    expertise: [],
    languages: ["Common", "Dwarvish"],
    tools: ["dice set", "vehicles (land)"],
    armor: ["light", "medium", "heavy", "shields"],
    weapons: ["simple", "martial"],
  },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
  gold: 10,
  copper: 0,
  feats: [],
  // The fighting style rides as a "choice" feature, as the builder saves it.
  features: [{ name: "Fighting Style: Defense", source: "choice" }],
  asiChoices: [],
  spellcasting: null,
  notes: "",
});
// A Life Domain cleric in the library, for the builder's subclass training
// (issue 251): the domain's heavy armor is said on the calling step and kept.
const LIFE_NAME = "Wren Ashdown";
const wren = createCharacter(world.owner.id, 1, {
  name: LIFE_NAME,
  race: "human",
  class: "cleric",
  subclass: "Life Domain",
  background: "acolyte",
  alignment: "NG",
  abilities: { str: 15, dex: 11, con: 14, int: 9, wis: 16, cha: 13 },
  maxHp: 10,
  ac: 16,
  acOverride: false,
  speed: 30,
  hitDice: { die: "d8", total: 1, spent: 0 },
  proficiencies: {
    saves: ["wis", "cha"],
    skills: ["insight", "religion", "medicine", "persuasion"],
    expertise: [],
    languages: ["Common", "Dwarvish", "Elvish", "Giant"],
    tools: [],
    armor: ["light", "medium", "shields", "heavy"],
    weapons: ["simple"],
  },
  equipment: [
    { name: "Mace", qty: 1, equipped: true },
    { name: "Chain mail", qty: 1, equipped: true },
  ],
  gold: 15,
  copper: 0,
  feats: [],
  features: [],
  asiChoices: [],
  spellcasting: {
    ability: "wis",
    slots: { 1: { max: 2, used: 0 } },
    cantrips: ["Guidance", "Sacred Flame", "Spare the Dying"],
    prepared: ["Command", "Healing Word", "Sanctuary", "Shield of Faith"],
    known: [],
  },
  notes: "",
});
await kit.fight(1, { heroFaces: { [tavi.id]: 19 } });
const [goblin] = world.enemies();
kit.place(tavi.id, 2, 2);
kit.place(goblin.id, 3, 2);
kit.giveTurn(tavi.id);
// A handaxe knocked loose lies beside Tavi (issue #424): the board draws it
// within reach, and the Hand offers to pick it up.
const { insertDroppedItem } = await import("../../src/lib/db/dropped-items.ts");
insertDroppedItem({
  campaignId: world.campaignId,
  mapId: kit.map().id,
  x: 2,
  y: 3,
  place: "",
  item: { name: "Handaxe", qty: 1 },
  droppedBy: "Goblin 1",
});

// A campaign still in its lobby, for the lobby pages and the cover dialog.
const lobby = campaigns.createCampaign(world.owner.id, {
  title: LOBBY_TITLE,
  description: "A table that has not started.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 1,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});

// A DM offer waiting on the lead's own character, so the offer bar has
// something to settle (issue 239). Bree is the second Party card to arrange
// (issue 240).
const itemProposals = await import("../../src/lib/db/item-proposals.ts");
const offer = itemProposals.insertItemProposal({
  campaignId: world.campaignId,
  turnId: null,
  characterId: tavi.id,
  userId: world.owner.id,
  toolName: "grant_item",
  argsJson: JSON.stringify({ characterId: tavi.id, item: "Healing potion", qty: 1, reason: "found in the mill" }),
  summary: "Give Healing potion to Tavi Lockwhisper",
  reason: "found in the mill",
  seq: campaigns.allocateSeq(world.campaignId),
});
// A quiet table the AI narrates, with no fight: the lead's cleric holds
// Spirit Guardians (issue 252) and the player's Bree is seated beside her,
// so the party has a plan to coordinate (issue 254).
const QUIET_TITLE = "Quiet Crossing";
const { heroInput } = await import("../lib/enforce-world.mjs");
const sheets = await import("../../src/lib/db/sheets.ts");
const quiet = campaigns.createCampaign(world.owner.id, {
  title: QUIET_TITLE,
  description: "A ford at dusk, nothing hunting the party yet.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 5,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
const joinedQuiet = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(quiet.id).inviteCode);
if ("error" in joinedQuiet) {
  throw new Error(`could not seat the player at ${QUIET_TITLE}: ${joinedQuiet.error}`);
}
campaigns.setCampaignStatus(quiet.id, "active");
const ama = sheets.createSheet(
  quiet.id,
  world.owner.id,
  5,
  heroInput({
    name: "Sister Ama",
    class: "cleric",
    level: 5,
    abilities: { wis: 16 },
    spellcasting: {
      ability: "wis",
      slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } },
      prepared: ["Bless", "Spirit Guardians", "Hold Person", "Cure Wounds"],
      known: [],
      cantrips: ["Sacred Flame"],
    },
    equipment: [{ name: "Mace", qty: 1, equipped: true }, { name: "Component pouch", qty: 1 }],
  }),
);
sheets.patchSheet(ama.id, { concentratingOn: "Spirit Guardians" });
const corin = sheets.createSheet(quiet.id, player.id, 5, heroInput({ name: "Corin Vale", class: "fighter", level: 5 }));
messages.insertCampaignMessage({
  campaignId: quiet.id,
  seq: campaigns.allocateSeq(quiet.id),
  authorType: "dm",
  speech: [],
  content: "The ford is quiet. Across the water a lantern swings on the ferryman's hut, and the rope bridge creaks in the wind.",
});

// A table whose newest passage carries the receipts of two rituals, one the
// server finished and one the rules refused (PR 1254,
// src/lib/dm/ritual-outcome.ts): scenario 159 reads the cards by night and
// by day, on the desk and on a phone.
const receipts = campaigns.createCampaign(world.owner.id, {
  title: "Chalk Circle",
  description: "A sealed vault, and time enough for a ritual.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 5,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
campaigns.setCampaignStatus(receipts.id, "active");
const scribe = sheets.createSheet(receipts.id, world.owner.id, 5, heroInput({ name: "Rowan Ashby", class: "wizard", level: 5 }));
messages.insertCampaignMessage({
  campaignId: receipts.id,
  seq: campaigns.allocateSeq(receipts.id),
  authorType: "dm",
  speech: [],
  content: "Rowan draws the last chalk line, and the dust of the vault begins to glow where old magic lies.",
  ritualOutcomes: [
    { kind: "ritual-completed", casterId: scribe.id, caster: scribe.name, spell: "Detect Magic", minutes: 10 },
    { kind: "ritual-refused", casterId: scribe.id, caster: scribe.name, spell: "Mage Armor" },
  ],
});

// A table one person plays with an AI storyteller and a party companion who
// takes their orders in fights (src/lib/dm/companion-command.ts): the "In
// fights" picker on the companion's Party card.
const COMMAND_TITLE = "Command Table";
const commandTable = campaigns.createCampaign(world.owner.id, {
  title: COMMAND_TITLE,
  description: "A long road, one traveller and a friend who came along.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 3,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
campaigns.setCampaignStatus(commandTable.id, "active");
sheets.createSheet(commandTable.id, world.owner.id, 3, heroInput({ name: "Kell Brand", class: "fighter", level: 3 }));
const { createCompanionUser } = await import("../../src/lib/db/users.ts");
const pipBot = createCompanionUser("Pip Thistle");
const pip = sheets.createSheet(commandTable.id, pipBot.id, 3, heroInput({ name: "Pip Thistle", class: "rogue", level: 3 }));
sheets.markSheetAsCompanion(pip.id, "party", "Quick, cheerful, and never far from a joke.");
sheets.setCompanionCommander(pip.id, world.owner.id);

// The seeded turn below, so lore-trace can tell its trace from one a later
// scenario's turn on the quiet table left.
let quietLoreTurnId = "";
// The quiet table's world lore and the record a turn left of it (issue
// 305): four crossings the lead tagged as a set, one of them secret, a
// pinned entry, and lore about other things. The trace is the one turn
// retrieval builds for a player asking for every crossing, kept on a
// finished DM turn so the lead's Context panel has something to show.
{
  const { insertLoreEntry, embedPendingLore } = await import("../../src/lib/db/lore.ts");
  const { buildTurnRetrieval } = await import("../../src/lib/dm/context-retrieval.ts");
  const { createDmTurn, saveDmTurn } = await import("../../src/lib/db/dm-turns.ts");
  const fordLore = (title, body, extra = {}) =>
    insertLoreEntry({ campaignId: quiet.id, category: "geography", title, body, tags: [], ...extra });
  const guild = fordLore("The Ferry Guild", "The guild licenses every boat on the river and fines anyone who rows without a token.", { category: "factions" });
  getDatabase().prepare(`UPDATE lore_entries SET pinned = 1 WHERE id = ?`).run(guild.id);
  fordLore("The Ferry", "The ferryman takes a silver piece a head and more after dark.", { tags: ["crossing"] });
  fordLore("The Rope Bridge", "Forty planks over the gorge, three of them rotten. It holds two at a time.", { tags: ["crossing"] });
  fordLore("The Drowned Ford", "A sunken causeway a hand under the water at low tide; the smugglers mark it with reeds.", { tags: ["crossing"], visibility: "dm" });
  fordLore("The Shallows", "Waist-deep in late summer, chest-deep after rain, and the current pulls downstream.", { tags: ["crossing"] });
  fordLore("Harvest Festival", "At the end of summer the farmers burn a straw giant and dance until morning.");
  fordLore("The Lich of the Fens", "A lich sleeps beneath the fens and dreams of the kingdom it lost.");
  await embedPendingLore(quiet.id);
  const retrieval = await buildTurnRetrieval(campaigns.getCampaignById(quiet.id), [
    { authorType: "player", content: "How do we get over the river? Tell me every crossing." },
  ]);
  if (!retrieval.loreTrace) {
    throw new Error("the quiet table's lore left no trace");
  }
  const turn = createDmTurn(quiet.id, []);
  quietLoreTurnId = turn.id;
  saveDmTurn({
    ...turn,
    status: "done",
    contextTrace: {
      limitTokens: 40_000,
      promptTokens: 9_000,
      blocks: [{ id: "game-state", kind: "state", tokens: 3_000, included: true, reason: "always included", position: 1 }],
      lore: retrieval.loreTrace,
    },
  });
}

// A table of three accounts that have never met a tour, for the tours'
// account record (issue 306): one finishes the table's tour in one browser
// and must not meet it in another, one shares that browser, and one signs in
// where an old per-browser flag is waiting. Its own table, so the other
// scenarios' parties are unchanged.
const TOUR_TITLE = "First Visit";
const tourTable = campaigns.createCampaign(world.owner.id, {
  title: TOUR_TITLE,
  description: "A road inn, for meeting the table's tour.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 3,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
const tourAccounts = ["walker", "sharer", "heir"].map((label, index) => {
  const user = world.addUser(label);
  const joined = campaigns.joinByInviteCode(user.id, campaigns.getCampaignById(tourTable.id).inviteCode);
  if ("error" in joined) {
    throw new Error(`could not seat ${label} at ${TOUR_TITLE}: ${joined.error}`);
  }
  sheets.createSheet(tourTable.id, user.id, 3, heroInput({ name: ["Wren Walker", "Sela Sharer", "Hob Heir"][index], class: "fighter", level: 3 }));
  return user;
});
campaigns.setCampaignStatus(tourTable.id, "active");
messages.insertCampaignMessage({
  campaignId: tourTable.id,
  seq: campaigns.allocateSeq(tourTable.id),
  authorType: "dm",
  speech: [],
  content: "The inn's fire is low and the road outside is empty. Someone has left a map pinned to the door.",
});

// A lobby whose imported prep already wrote a story arc, so the lead is
// told before AI Story Setup runs over it (issue 249).
const PREP_TITLE = "Prepared Lobby";
const { normalizeStoryArc } = await import("../../src/lib/dm/arc-logic.ts");
const prepared = campaigns.createCampaign(world.owner.id, {
  title: PREP_TITLE,
  description: "A lobby with a storyboard already in.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 1,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
campaigns.setStoryArc(
  prepared.id,
  normalizeStoryArc({
    premise: "The mill wheel has stopped and the miller's girl is gone.",
    beats: ["The wheel stops at dusk.", "Marla confesses what she saw.", "The wheelhouse opens."],
  }),
);

// Tables in play the Setup tab ends, one per viewport so the second run
// does not open a table the first already closed, and an earlier, finished
// campaign with prep to bring into them mid-campaign. A campaign rather than
// a workshop because the lead's workshop shelf stays empty for
// empty-states; both are the same copy (src/lib/db/import-sources.ts).
const { insertRollTable } = await import("../../src/lib/db/roll-tables.ts");
const PREP_SOURCE_TITLE = "Old Harbour";
const prepSource = campaigns.createCampaign(world.owner.id, {
  title: PREP_SOURCE_TITLE,
  description: "A finished campaign with prep worth reusing.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 1,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
campaigns.setCampaignStatus(prepSource.id, "ended");
insertRollTable({
  campaignId: prepSource.id,
  name: "Ferry Rumours",
  entries: [
    { min: 1, max: 1, text: "The ferryman owes the river hag a debt." },
    { min: 2, max: 2, text: "A lantern on the far bank never goes out." },
  ],
  createdByUserId: world.owner.id,
});
const closing = {};
for (const viewport of ["desktop", "laptop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Closing Table (${viewport})`,
    description: "A table near the end of its story.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Wynn Ashdown", class: "fighter", level: 3 }));
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [],
    content: "The last bell rings over the harbour. The road home is open.",
  });
  closing[viewport] = table.id;
}

// A table per viewport for the Bonds a party has with whoever travels with
// it (issue 580): the lead runs it as its GM, two players' characters sit
// at it, and a patron prepared as friendly has not been met yet.
const bondTables = {};
{
  const npcs = await import("../../src/lib/db/npcs.ts");
  const bonds = await import("../../src/lib/db/relationships.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Bonds Table (${viewport})`,
      description: "A road with company on it.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", companions: "full" },
    });
    // Seated before the table starts: a started table refuses a code
    // (src/lib/db/campaigns.ts admitsByRow), and the player never sat here.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const kael = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3 }));
    const other = world.addUser("bonds");
    campaigns.joinByInviteCode(other.id, campaigns.getCampaignById(table.id).inviteCode);
    const lyra = sheets.createSheet(table.id, other.id, 3, heroInput({ name: "Lyra Venn", class: "wizard", level: 3 }));
    npcs.upsertNpc({ campaignId: table.id, name: "Mira Vell", attitude: "friendly", gender: "Female" });
    // A companion Kael married, with a long two-word name (issue 644): at
    // phone width its "companion" label ran under the standing chip.
    const hollisBot = createCompanionUser("Sir Hollis Stonebridge");
    const hollis = sheets.createSheet(table.id, hollisBot.id, 3, heroInput({ name: "Sir Hollis Stonebridge", class: "paladin", level: 3 }));
    sheets.markSheetAsCompanion(hollis.id, "party", "Keeps his word.");
    const vows = bonds.ensureRelationship({ campaignId: table.id, characterId: kael.id, characterName: kael.name, subjectKind: "companion", subjectName: hollis.name });
    bonds.patchRelationship(vows.id, { approval: 100, romance: "married" });
    bondTables[viewport] = { id: table.id, kael: kael.id, lyra: lyra.id };
  }
}

// A table per viewport that began with someone the party already knew
// (issue 731): its patron was marked "Friends" with how they know her, so
// both heroes' bonds with her opened at Cordial as the table began, her line
// their first memory.
const knownTables = {};
{
  const npcs = await import("../../src/lib/db/npcs.ts");
  const { blankDraft } = await import("../../src/lib/npcs/forge.ts");
  const { openPreStoryTies } = await import("../../src/lib/dm/known-before.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Known Table (${viewport})`,
      description: "A caravan road, and an old employer.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3 }));
    const other = world.addUser("known");
    campaigns.joinByInviteCode(other.id, campaigns.getCampaignById(table.id).inviteCode);
    sheets.createSheet(table.id, other.id, 3, heroInput({ name: "Lyra Venn", class: "wizard", level: 3 }));
    npcs.createNpcFromDraft(table.id, {
      ...blankDraft(),
      name: "Maren Dusk",
      attitude: "friendly",
      gender: "Female",
      knownBefore: { grade: "friend", how: "She hired you twice to guard her caravans." },
    });
    openPreStoryTies(campaigns.getCampaignById(table.id));
    campaigns.setCampaignStatus(table.id, "active");
    knownTables[viewport] = table.id;
  }
}

// A table per viewport for the composer's @ menu (issue 650): a person runs
// it as its GM and the lead plays at it, so the lead's seat holds only the
// people the story has named. Sildar was named in the GM's narration; Iarno
// is prepared and never named, and no player's menu or device may hold him.
// Two places are on the map, one of them with an accent and an apostrophe.
const nameTables = {};
{
  const npcs = await import("../../src/lib/db/npcs.ts");
  const { upsertCurrentLocation, insertKnownLocation } = await import("../../src/lib/db/locations.ts");
  for (const viewport of ["desktop", "phone"]) {
    const gm = world.addUser("names-gm");
    const table = campaigns.createCampaign(gm.id, {
      title: `Names Table (${viewport})`,
      description: "A town with too many names to spell.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    for (const user of [world.owner, player]) {
      const seated = campaigns.joinByInviteCode(user.id, campaigns.getCampaignById(table.id).inviteCode);
      if (seated.error) {
        throw new Error(`a player could not join ${table.title}: ${seated.error}`);
      }
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Rowan Ashby", class: "fighter", level: 3 }));
    sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Bree Underhill", class: "rogue", level: 3 }));
    npcs.upsertNpc({ campaignId: table.id, name: "Sildar Hallwinter", aliases: ["Sildar"] });
    npcs.upsertNpc({ campaignId: table.id, name: "Iarno Albrek" });
    upsertCurrentLocation({ campaignId: table.id, name: "Phandalin" });
    insertKnownLocation({ campaignId: table.id, name: "Thundertree's Côte" });
    messages.insertCampaignMessage({
      campaignId: table.id,
      seq: campaigns.allocateSeq(table.id),
      authorType: "dm",
      userId: gm.id,
      content: "Sildar Hallwinter waves you over to the fire.",
      speech: [],
    });
    nameTables[viewport] = table.id;
    // And one the lead runs as its GM, holding the whole cast: Narrate
    // offers Iarno too, marked as not introduced yet.
    const run = campaigns.createCampaign(world.owner.id, {
      title: `Names GM Table (${viewport})`,
      description: "The same town, from behind the screen.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(run.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${run.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(run.id, "active");
    sheets.createSheet(run.id, player.id, 3, heroInput({ name: "Bree Underhill", class: "rogue", level: 3 }));
    npcs.upsertNpc({ campaignId: run.id, name: "Sildar Hallwinter" });
    npcs.markNpcMet(npcs.getNpcByName(run.id, "Sildar Hallwinter").id);
    npcs.upsertNpc({ campaignId: run.id, name: "Iarno Albrek" });
    nameTables[`${viewport}Gm`] = run.id;
  }
}

// A table per viewport for the Plan scope of Ask (issue 1227): an AI narrates
// it and the lead steers it, so the lead holds the story's secrets and plays
// Kara beside the player's Brann. The arc has a played beat, the beat in
// play and two still ahead, for a proposal to reword, to skip and to be
// refused on.
// Two tables per viewport for a story plan that could not be written (the
// arc-run fixes): one with no plan at all, and one whose first act is played
// out with the next still a sketch. An AI narrates both and the lead steers
// them; the scenario points them at a stand-in storyteller that answers with
// no plan, and then with one.
const arcPlanTables = {};
{
  const { normalizeStoryArc } = await import("../../src/lib/dm/arc-logic.ts");
  for (const viewport of ["desktop", "phone"]) {
    const make = (title) => {
      const table = campaigns.createCampaign(world.owner.id, {
        title,
        description: "A fishing town on a cold black lake, and a bell that rings under it.",
        theme: "high-fantasy",
        maxPlayers: 6,
        startingLevel: 3,
        difficulty: "normal",
        gameSettings: { ttsEnabled: false, campaignLength: "short" },
      });
      campaigns.setCampaignStatus(table.id, "active");
      sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Grusha Ashtusk", class: "barbarian", level: 3 }));
      return table;
    };
    const bare = make(`No Plan Table (${viewport})`);
    const waiting = make(`Next Act Table (${viewport})`);
    campaigns.setStoryArc(
      waiting.id,
      normalizeStoryArc({
        premise: "A bell that should be silent has begun to ring beneath the black lake.",
        antagonist: "The Tidefather, bound beneath the drowned chapel.",
        acts: 1,
        beats: [
          { text: "The party arrives on the evening ferry.", status: "done", act: 1 },
          { text: "The drowned undercroft is found beneath the ferry house.", status: "done", act: 1 },
        ],
        cast: [{ id: "np1", name: "Ferryman Corl", role: "old ferryman", agenda: "row one last passenger across", status: "active" }],
        events: [{ id: "ev1", kind: "ally", name: "Corl rows them out", detail: "He knows the drowned streets", trigger: "the party asks", actHint: 1, status: "pending" }],
        saga: {
          title: "The Drowned Bell",
          plannedActs: 2,
          sketches: [
            { act: 1, milestone: "The undercroft is found", title: "Water Walkers", status: "detailed" },
            { act: 2, milestone: "The drowned quarter is crossed", title: "The Flooded Quarter", place: "The drowned old quarter", boss: { name: "The Wardenless", detail: "A skeletal automaton" }, status: "sketch" },
          ],
          finaleBoss: { name: "The Wardenless", detail: "A skeletal automaton" },
          sagaIndex: 1,
          priorSagas: [],
        },
      }),
    );
    arcPlanTables[viewport] = { bare: bare.id, waiting: waiting.id };
  }
}

const planTables = {};
{
  const { normalizeStoryArc } = await import("../../src/lib/dm/arc-logic.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Plan Table (${viewport})`,
      description: "A mining town being bled dry.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Kara Venn", class: "fighter", level: 3 }));
    sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Brann Holt", class: "rogue", level: 3 }));
    campaigns.setStoryArc(
      table.id,
      normalizeStoryArc({
        premise: "A mining town is being bled dry by its own baron.",
        antagonist: "Baron Oswin",
        acts: 2,
        beats: [
          { text: "The party arrives in Brackwater.", status: "done", act: 1 },
          { text: "The party hears of the missing miners.", status: "active", act: 1 },
          { text: "The party finds the foreman's ledger in the mine.", status: "pending", act: 1 },
          { text: "The baron's men come for the ledger.", status: "pending", act: 2 },
        ],
      }),
    );
    messages.insertCampaignMessage({
      campaignId: table.id,
      seq: campaigns.allocateSeq(table.id),
      authorType: "dm",
      content: "The road into Brackwater is quiet, and the company store is the only lit window.",
      speech: [],
    });
    planTables[viewport] = table.id;
  }
}

// A table per viewport for a romance the table hears of (issue 640): the
// lead runs it as its GM, the player's Kael is courting the companion Sir
// Hollis, who adores him, so every step asked of him is a certain yes.
const romanceTables = {};
{
  const bonds = await import("../../src/lib/db/relationships.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Romance Table (${viewport})`,
      description: "A road with someone dear on it.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", companions: "full" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const kael = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3 }));
    const hollisBot = createCompanionUser("Sir Hollis Stonebridge");
    const hollis = sheets.createSheet(table.id, hollisBot.id, 3, heroInput({ name: "Sir Hollis Stonebridge", class: "paladin", level: 3 }));
    sheets.markSheetAsCompanion(hollis.id, "party", "Keeps his word.");
    const courtship = bonds.ensureRelationship({ campaignId: table.id, characterId: kael.id, characterName: kael.name, subjectKind: "companion", subjectName: hollis.name });
    bonds.patchRelationship(courtship.id, { approval: 100, romance: "courting" });
    romanceTables[viewport] = { id: table.id, kael: kael.id };
  }
}

// A table per viewport for [[dice]] in lore (174-lore-dice-at-table): the
// lead runs it as its GM, so the storyteller's own search_lore is theirs to
// call, and the player is seated to read the same numbers.
const loreDiceTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Wolf Ferry Table (${viewport})`,
    description: "A river crossing with a toll.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
  if (seated.error) {
    throw new Error(`the player could not join ${table.title}: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Wren Ashford", class: "ranger", level: 3 }));
  loreDiceTables[viewport] = table.id;
}

// A table per viewport for a language with a dictionary (issue #1609,
// 182-language-dictionary): the player's hero speaks the first of the two
// languages the scenario makes, and not the second.
const dictionaryTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Reed Harbor Table (${viewport})`,
    description: "A harbor where two tongues are written.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
  if (seated.error) {
    throw new Error(`the player could not join ${table.title}: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const hero = heroInput({ name: "Ilse Marrow", class: "ranger", level: 3 });
  sheets.createSheet(table.id, player.id, 3, { ...hero, proficiencies: { ...hero.proficiencies, languages: ["Common", `Reedspeech ${viewport}`] } });
  dictionaryTables[viewport] = table.id;
}

// A table per viewport for the DM's Stop (issue 383): its turn runs against
// a model the scenario starts and never lets answer.
const stopTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Stop Table (${viewport})`,
    description: "A table whose storyteller never answers.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Ilse Marr", class: "fighter", level: 3 }));
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [],
    content: "The ferry waits at the pier, its lantern hissing in the fog.",
  });
  stopTables[viewport] = table.id;
}

// A table per viewport for the quest card (issue 581): two open quests on
// the log, the oldest with a step ticked, so the card shows its next step;
// the scenario finishes them one by one.
const questTables = {};
{
  const { insertQuest } = await import("../../src/lib/db/quests.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Quest Table (${viewport})`,
      description: "A waystone that is going out.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Ilse Marr", class: "fighter", level: 3 }));
    const light = insertQuest({
      campaignId: table.id,
      title: "Light for Brackenford",
      objectives: [
        { id: "o1", text: "Find the shard", done: true },
        { id: "o2", text: "Restore the Crimson Waystone's protection", done: false },
      ],
    });
    const ferry = insertQuest({ campaignId: table.id, title: "The Ferryman's Toll", objectives: [{ id: "o1", text: "Pay or outwit the ferryman", done: false }] });
    insertQuest({ campaignId: table.id, title: "The Abbot's Secret", visibility: "dm" });
    questTables[viewport] = { id: table.id, light: light.id, ferry: ferry.id };
  }
}

// A table per viewport whose party is split (shops-and-pay): the lead's Ode
// stands at the Salt Market while the scene is at the Temple Square, with a
// shop at each. A finished quest still owes its pay, Ode carries a jar whose
// words are longer than a name, and the act's treasure has just been left.
const payTables = {};
{
  const { insertShop } = await import("../../src/lib/db/shops.ts");
  const { insertQuest } = await import("../../src/lib/db/quests.ts");
  const { upsertCurrentLocation, insertKnownLocation } = await import("../../src/lib/db/locations.ts");
  const { getParty, setParty } = await import("../../src/lib/db/party.ts");
  const { createDmTurn, saveDmTurn } = await import("../../src/lib/db/dm-turns.ts");
  const { leaveActHoard } = await import("../../src/lib/dm/hoard.ts");
  const { namedThing } = await import("../../src/lib/schemas/sheet.ts");
  const other = world.addUser("paid");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Pay Table (${viewport})`,
      description: "A salt town with two counters.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const seated = campaigns.joinByInviteCode(other.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the second player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const jar = namedThing("Sealed glass jar with a thin blue flame inside, labelled in a quartermaster's hand: do not open before Veydra");
    const ode = sheets.createSheet(table.id, world.owner.id, 3, { ...heroInput({ name: "Ode", class: "wizard", level: 3 }), gold: 40, equipment: [{ name: "Quarterstaff", qty: 1 }, { ...jar, qty: 1 }] });
    const isk = sheets.createSheet(table.id, other.id, 3, { ...heroInput({ name: "Isk", class: "fighter", level: 3 }), gold: 10 });
    const market = insertKnownLocation({ campaignId: table.id, name: "Salt Market" });
    const square = upsertCurrentLocation({ campaignId: table.id, name: "Temple Square" });
    insertShop(table.id, { name: "The Glasswright's Stall", locationId: market.id, locationName: market.name, kind: "curiosities", markup: 1, stock: [{ itemName: "Glass Bottle", qty: 6, priceCp: 200, note: "" }, { itemName: "Hooded Lantern", qty: 2, priceCp: 500, note: "" }] });
    insertShop(table.id, { name: "Temple Candles", locationId: square.id, locationName: square.name, kind: "general", markup: 1, stock: [{ itemName: "Candle", qty: 20, priceCp: 1, note: "" }] });
    const quest = insertQuest({ campaignId: table.id, title: "The Dusk-Road Contract", objectives: [{ id: "o1", text: "Walk the lamps to Veydra", done: true }], status: "done", reward: { copper: 5000, each: true, from: "Lamp-Warden Voss", paid: {} } });
    campaigns.setStoryArc(table.id, {
      premise: "The Waste wakes.",
      stakes: "All water.",
      acts: 2,
      beats: [
        { act: 1, text: "Open the cistern.", status: "active" },
        { act: 2, text: "Face the Curator.", status: "pending" },
      ],
    });
    const turn = createDmTurn(table.id, [], "ai");
    if (!leaveActHoard(table.id, turn.id)) {
      throw new Error("the pay table's treasure was not left");
    }
    saveDmTurn({ ...turn, status: "done" });
    setParty(table.id, { ...getParty(table.id), away: [{ place: market.name, ids: [ode.id], heard: campaigns.allocateSeq(table.id), left: 0 }] });
    payTables[viewport] = { id: table.id, ode: ode.id, isk: isk.id, quest: quest.id };
  }
}

// A table per viewport for the wardrobe (issues 411 and 412): the lead's
// netrunner, a genre class whose features explain themselves only once the
// cyberpunk catalog has been fetched, wears one magic cloak and carries a
// second.
const wardrobe = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Wardrobe (${viewport})`,
    description: "A safehouse with a rack of coats by the door.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(
    table.id,
    world.owner.id,
    3,
    heroInput({
      name: "Vex Halloran",
      class: "netrunner",
      level: 3,
      equipment: [
        { name: "Leather", qty: 1, equipped: true },
        { name: "Cloak of Protection", qty: 1, equipped: true, attuned: true },
        { name: "Cloak of Elvenkind", qty: 1, equipped: false, attuned: true },
        { name: "Ring of Spell Storing", qty: 1, equipped: true, storedSpells: [{ spell: "Fireball", level: 3, saveDc: 15, attackBonus: 7 }] },
        // For the paperdoll: a wand is held, in hand beside the weapons, and
        // an orb has no place on the body, so it is under Other items.
        { name: "Wand of Magic Missiles", qty: 1, equipped: false },
        { name: "Crystal Ball", qty: 1, equipped: false },
        { name: "Bracers of Defense", qty: 1, equipped: true, attuned: false },
        { name: "Quiver", qty: 1 },
        { name: "Lute", qty: 1 },
        { name: "Drum", qty: 1 },
        { name: "Dust of Disappearance", qty: 1 },
        { name: "Backpack", qty: 1 },
        { name: "Thieves' Tools", qty: 1 },
        { name: "Holy Symbol", qty: 1 },
        { name: "Component Pouch", qty: 1 },
        { name: "Rations (1 day)", qty: 1 },
        { name: "Waterskin", qty: 1 },
        { name: "Bedroll", qty: 1 },
      ],
    }),
  );
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [],
    content: "Rain ticks on the safehouse window. Two cloaks hang by the door.",
  });
  wardrobe[viewport] = table.id;
}

// A table per viewport for a mount's tack (issue 1038): the lead's rider
// carries a military saddle nobody has spoken for, which is on her mount,
// and saddlebags she packed.
const tackTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Tack (${viewport})`,
    description: "A stable yard at first light.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(
    table.id,
    world.owner.id,
    3,
    heroInput({
      name: "Tamsin Reed",
      class: "fighter",
      level: 3,
      equipment: [
        { name: "Chain Mail", qty: 1, equipped: true },
        { name: "Longsword", qty: 1, equipped: true },
        { name: "Saddle, Military", qty: 1 },
        { name: "Saddlebags", qty: 1, equipped: false },
      ],
    }),
  );
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [],
    content: "The warhorse stamps in its stall, already saddled.",
  });
  tackTables[viewport] = table.id;
}

// A table per viewport whose GM has put the lead's character in the
// spotlight after a short rest, so the lead can answer it with a direction.
// Its own table, since that direction wakes the GM.
const SPOTLIGHT_TITLE = "Spotlight Table";
const spotlightTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `${SPOTLIGHT_TITLE} (${viewport})`,
    description: "A roadside camp after a short rest.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 5,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Krag Ironhorn", class: "fighter", level: 5 }));
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [],
    content: "The hour's rest is over. Krag, spend your remaining Hit Dice on your sheet if you need them.",
  });
  campaigns.setFloor(table.id, {
    mode: "spotlight",
    userIds: [world.owner.id],
    prompt: "Spend your remaining Hit Dice on your sheet.",
    respondedUserIds: [],
  });
  spotlightTables[viewport] = table.id;
}

// A table the AI runs whose lead plays unspoiled (issue 1688): news the
// party has not heard, a person not met and a roll behind the screen are
// seeded, and the lead's own screen is sent none of them until the switch
// on the lead's desk is turned off. One per viewport: the scenario turns it.
const unspoiledTables = {};
{
  const unspoiledNpcs = await import("../../src/lib/db/npcs.ts");
  const unspoiledFacts = await import("../../src/lib/db/facts.ts");
  const unspoiledRolls = await import("../../src/lib/db/rolls.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Unspoiled Table (${viewport})`,
      description: "A harbour town with a bell that tolls at midnight.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, playUnspoiled: true },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Kara Venn", class: "rogue", level: 3 }));
    messages.insertCampaignMessage({
      campaignId: table.id,
      seq: campaigns.allocateSeq(table.id),
      authorType: "dm",
      speech: [],
      content: "The bell of Saltmere tolls at midnight, and the reeds along the harbour wall are very still.",
    });
    unspoiledFacts.insertFact({ campaignId: table.id, category: "world", subject: "The bell", fact: "It tolls at midnight.", source: "manual" });
    unspoiledFacts.insertFact({ campaignId: table.id, category: "world", subject: "The coast road", fact: "The Reed Court has cut the coast road.", knownBy: "dm", source: "simulation", news: true });
    unspoiledNpcs.markNpcMet(unspoiledNpcs.upsertNpc({ campaignId: table.id, name: "Old Tamsin", role: "bell-keeper" }).id);
    unspoiledNpcs.upsertNpc({ campaignId: table.id, name: "Quell the Smuggler", role: "smuggler", trait: "counts boats by lamplight" });
    unspoiledRolls.insertRoll({
      campaignId: table.id,
      requestedBy: "dm",
      kind: "check",
      detail: "A bandit creeps through the reeds",
      result: { expression: "1d20", total: 1, rolls: [{ sides: 20, value: 1, kept: true }], modifier: 0 },
      visibility: "dm",
    });
    unspoiledTables[viewport] = table.id;
  }
}

// A party the record has in two places (issue 1630): Kael and Tovin with the
// story in the yard, Mira down in the basement. Its lead corrects where each
// of them is, so it is one per viewport and no other scenario's.
const splitTables = {};
{
  const { upsertCurrentLocation, insertKnownLocation } = await import("../../src/lib/db/locations.ts");
  const { getParty, setParty } = await import("../../src/lib/db/party.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Split Table (${viewport})`,
      description: "An inn with a yard, and a basement under it.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, multiCharacter: "all_active" },
    });
    campaigns.setCampaignStatus(table.id, "active");
    const [, , mira] = ["Kael Reed", "Tovin Ash", "Mira Holt"].map((name) => sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name, class: "rogue", level: 3 })));
    insertKnownLocation({ campaignId: table.id, name: "The Basement" });
    upsertCurrentLocation({ campaignId: table.id, name: "The Yard" });
    campaigns.setCampaignScene(table.id, "The Yard");
    const seq = campaigns.allocateSeq(table.id);
    messages.insertCampaignMessage({ campaignId: table.id, seq, authorType: "dm", speech: [], content: "Rain drums on the yard's cobbles. Below, something scrapes." });
    setParty(table.id, { ...getParty(table.id), away: [{ place: "The Basement", ids: [mira.id], heard: seq, left: 0 }] });
    splitTables[viewport] = { id: table.id, mira: mira.id };
  }
}

// A table at a village whose smithy the DM just opened (shops in play):
// the "is open" line that opening wrote, whose Browse wares opens the
// Market on the shop. Its own table, so no other scenario's chat or atlas
// gains a line or a place.
const MARKET_TITLE = "Market Table";
const MARKET_SHOP = "Brann's Forge";
const marketTable = campaigns.createCampaign(world.owner.id, {
  title: MARKET_TITLE,
  description: "A village forge with its doors open.",
  theme: "high-fantasy",
  maxPlayers: 4,
  startingLevel: 3,
  difficulty: "normal",
  // Two characters of the lead's own, so a Play as switch shows the Market
  // reading the new one's prices (shop-browse).
  gameSettings: { ttsEnabled: false, multiCharacter: "one_active" },
});
campaigns.setCampaignStatus(marketTable.id, "active");
const marketHero = sheets.createSheet(marketTable.id, world.owner.id, 3, heroInput({ name: "Wren Ashby", class: "fighter", level: 3 }));
const marketSecond = sheets.createSheet(marketTable.id, world.owner.id, 3, heroInput({ name: "Tamsin Ashby", class: "rogue", level: 3 }));
// Coin for the counter: the scenario buys one thing in each viewport, and
// the purchase leaves its line in the chat.
sheets.patchSheet(marketHero.id, { gold: 400, copper: 0 });
{
  const { upsertCurrentLocation } = await import("../../src/lib/db/locations.ts");
  const { handleOpenShop } = await import("../../src/lib/dm/shop-tools.ts");
  const { listShops, updateShop } = await import("../../src/lib/db/shops.ts");
  upsertCurrentLocation({ campaignId: marketTable.id, name: "Oakhollow" });
  messages.insertCampaignMessage({
    campaignId: marketTable.id,
    seq: campaigns.allocateSeq(marketTable.id),
    authorType: "dm",
    speech: [],
    content: "Heat rolls out of the forge. Brann looks up from a half-finished axe head and nods at the racks along the wall.",
  });
  const opened = handleOpenShop(campaigns.getCampaignById(marketTable.id), JSON.stringify({ name: MARKET_SHOP, kind: "smith", size: "village" }));
  if (!opened.ok) {
    throw new Error(`could not open ${MARKET_SHOP}: ${JSON.stringify(opened)}`);
  }
  // Tamsin already leaned on Brann and pushed too hard: an Intimidation
  // that failed badly, two steps up for her alone, a price Wren's one
  // Persuasion try can never land on.
  const forge = listShops(marketTable.id).find((entry) => entry.name === MARKET_SHOP);
  updateShop(forge.id, { haggles: [{ ids: [marketSecond.id], steps: 2, skill: "intimidation" }] });
}

// Issue 548: a made-up world seventeen places in, the way an AI DM left it
// before a place could be part of another (the names are the issue's own):
// every approach and room its own place, each anchored the way the old
// placement put it (reproduced below, 4 to 7 tiles from the first of its
// routes already drawn, then the first free tile in ring order), and the
// routes a web between them, then upgraded the way an old database is (its
// places filed once by name). One table per viewport: the region-map
// scenario files places on it.
const REGION_TITLE = "Region Table";
const REGION_PLACES = [
  ["Thornhollow Village Hall", ["Thornhollow Fair"]],
  ["Thornhollow Fair", ["Thornhollow Village Hall", "Thornhollow Village Hall Approach", "Thornhollow Smithy", "Thornhollow Road"]],
  ["Thornhollow Village Hall Approach", ["Thornhollow Village Hall", "Thornhollow Fair"]],
  ["Thornhollow Smithy", ["Thornhollow Fair", "Thornhollow Road"]],
  ["Thornhollow Road", ["Thornhollow Fair", "Thornhollow Smithy", "Duskleaf Road", "Duskleaf Shrine"]],
  ["Duskleaf Road", ["Thornhollow Road", "Duskleaf Shrine"]],
  ["Duskleaf Shrine", ["Duskleaf Road", "Duskleaf Shrine Root Cellar", "Briarwatch Provisioning Road", "Thornhollow Road"]],
  ["Duskleaf Shrine Root Cellar", ["Duskleaf Shrine"]],
  ["Briarwatch Provisioning Road", ["Duskleaf Shrine", "Briarwatch Tower", "Hollowroot Survey Trail"]],
  ["Briarwatch Tower", ["Briarwatch Provisioning Road", "Hollowroot Vault Woodland Approach"]],
  ["Hollowroot Survey Trail", ["Briarwatch Provisioning Road", "Second Hollowroot Waystone Woodland Flank", "Hollowroot Vault Woodland Approach"]],
  ["Second Hollowroot Waystone Woodland Flank", ["Hollowroot Survey Trail", "Second Hollowroot Waystone Bend"]],
  ["Second Hollowroot Waystone Bend", ["Second Hollowroot Waystone Woodland Flank", "Third Hollowroot Waystone Approach", "First Hollowroot Waystone Approach"]],
  ["Third Hollowroot Waystone Approach", ["Second Hollowroot Waystone Bend"]],
  ["First Hollowroot Waystone Approach", ["Second Hollowroot Waystone Bend", "Hollowroot Vault Woodland Approach"]],
  ["Hollowroot Vault Woodland Approach", ["First Hollowroot Waystone Approach", "Hollowroot Vault Entrance Passage", "Briarwatch Tower", "Hollowroot Survey Trail"]],
  ["Hollowroot Vault Entrance Passage", ["Hollowroot Vault Woodland Approach"]],
];
const regionTables = {};
{
  const { upsertCurrentLocation, listLocations } = await import("../../src/lib/db/locations.ts");
  const { regenerateOverworld } = await import("../../src/lib/db/overworld.ts");
  const { fnv1a, mulberry32, tileAt } = await import("../../src/lib/overworld/logic.ts");
  const { textKey } = await import("../../src/lib/language/text-logic.ts");
  const { fileSubAreasByName } = await import("../../src/lib/db/place-parents-backfill.ts");
  const oldPlacement = (terrain, width, height, existing, connected, name) => {
    const rng = mulberry32(fnv1a(textKey(name)));
    let start;
    if (connected) {
      const angle = rng() * Math.PI * 2;
      const distance = 4 + rng() * 3;
      start = { x: Math.round(connected.x + Math.cos(angle) * distance), y: Math.round(connected.y + Math.sin(angle) * distance) };
    } else if (existing.length) {
      const anchor = existing[existing.length - 1];
      const angle = rng() * Math.PI * 2;
      start = { x: Math.round(anchor.x + Math.cos(angle) * 6), y: Math.round(anchor.y + Math.sin(angle) * 6) };
    } else {
      start = { x: Math.floor(width / 2), y: Math.floor(height / 2) };
    }
    const clamp = (point) => ({ x: Math.min(width - 3, Math.max(2, point.x)), y: Math.min(height - 3, Math.max(2, point.y)) });
    const usable = (point) =>
      !["w", "m"].includes(tileAt(terrain, width, point.x, point.y)) &&
      !existing.some((anchor) => Math.abs(anchor.x - point.x) <= 1 && Math.abs(anchor.y - point.y) <= 1);
    if (usable(clamp(start))) return clamp(start);
    for (let radius = 1; radius < Math.max(width, height); radius += 1) {
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) === radius && usable(clamp({ x: start.x + dx, y: start.y + dy }))) {
            return clamp({ x: start.x + dx, y: start.y + dy });
          }
        }
      }
    }
    return clamp(start);
  };
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${REGION_TITLE} (${viewport})`,
      description: "Seventeen places of a made-up world.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Rook Vale", class: "ranger", level: 3 }));
    for (const [name, connections] of REGION_PLACES) {
      upsertCurrentLocation({ campaignId: table.id, name, layoutDescription: `${name}, as the party found it.`, connections });
    }
    const map = regenerateOverworld(table.id, { seed: 548 });
    const byName = new Map(listLocations(table.id).map((place) => [textKey(place.name), place]));
    const anchors = {};
    for (const [name, connections] of REGION_PLACES) {
      const connected = connections.map((other) => anchors[byName.get(textKey(other))?.id]).find(Boolean) ?? null;
      anchors[byName.get(textKey(name)).id] = oldPlacement(map.terrain, map.width, map.height, Object.values(anchors), connected, name);
    }
    getDatabase().prepare(`UPDATE overworld_maps SET anchors_json = ? WHERE campaign_id = ?`).run(JSON.stringify(anchors), table.id);
    // The table as an old database brings it: nothing filed, then the
    // upgrade's one pass by name.
    getDatabase().prepare(`UPDATE locations SET parent_name = NULL WHERE campaign_id = ?`).run(table.id);
    fileSubAreasByName(getDatabase(), table.id);
    regionTables[viewport] = table.id;
  }
}

// A journey something stopped (the full epic run of 2027-01-01, #36): ten
// hours of rowing toward Amberley Stair, found after one. The dice are set, so
// what finds them is the same every time. One per viewport: the scenario rows
// the rest.
const stoppedJourneyTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const dice = Math.random;
  const encounters = process.env.TIMESKIP_ENCOUNTERS;
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Tide Road (${viewport})`,
      description: "A rowboat on a dark coast, and a long way left to go.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", worldSimulation: true },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Fen Oakapple", class: "ranger", level: 3 }));
    const run = async (name, args) => {
      const out = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, { name, args });
      if (!out.ok) {
        throw new Error(`the stopped journey's ${name}: ${out.error}`);
      }
    };
    await run("move_party", { name: "Threepenny", scene: "harbour", visionClear: false, layoutDescription: "A terraced fishing town climbing the cliff." });
    process.env.TIMESKIP_ENCOUNTERS = "rolled";
    Math.random = () => 0;
    try {
      await run("travel", { aboard: "rowboat", pace: "normal", hours: 10, reason: "Auntie rows south toward Amberley Stair" });
    } finally {
      Math.random = dice;
      if (encounters === undefined) delete process.env.TIMESKIP_ENCOUNTERS;
      else process.env.TIMESKIP_ENCOUNTERS = encounters;
    }
    stoppedJourneyTables[viewport] = table.id;
  }
}

// Issue 1352: a table that spans three realms. The party stands at home on
// Saltmarsh Quay, whose ship sails 420 miles to Cinder Harbour in the
// Ashlands (a continent the players know); from Millbrook a portal the
// players have not found leads to the Glass Deep, a plane they have never
// heard of. The player is seated, so the realms scenario can read what a
// player sees. One table per viewport: the scenario moves the party.
const REALMS_TITLE = "Realms Table";
const realmTables = {};
{
  const { upsertCurrentLocation, insertKnownLocation, getLocationByName } = await import("../../src/lib/db/locations.ts");
  const { regenerateOverworld } = await import("../../src/lib/db/overworld.ts");
  const { createCrossing, createRealm } = await import("../../src/lib/db/realms.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${REALMS_TITLE} (${viewport})`,
      description: "Three lands, one sea route and a hidden portal.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const joined = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in joined) {
      throw new Error(`could not seat the player at ${REALMS_TITLE}: ${joined.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Wren Hale", class: "ranger", level: 3 }));
    insertKnownLocation({ campaignId: table.id, name: "Millbrook", layoutDescription: "A mill town up the river.", realmId: "" });
    upsertCurrentLocation({ campaignId: table.id, name: "Saltmarsh Quay", layoutDescription: "Tarred piers and gulls.", connections: ["Millbrook"], realmId: "" });
    regenerateOverworld(table.id, { seed: 1352, realmId: "" });
    const ashlands = createRealm(table.id, { name: "The Ashlands", kind: "continent", discovered: true, danger: 150 });
    const deep = createRealm(table.id, { name: "The Glass Deep", kind: "plane" });
    if ("error" in ashlands || "error" in deep) {
      throw new Error("could not make the realms table's realms");
    }
    insertKnownLocation({ campaignId: table.id, name: "Cinder Harbour", layoutDescription: "Black sand and ash-grey sails.", realmId: ashlands.id });
    insertKnownLocation({ campaignId: table.id, name: "Ember Steps", layoutDescription: "Terraces over a cooling flow.", connections: ["Cinder Harbour"], realmId: ashlands.id });
    insertKnownLocation({ campaignId: table.id, name: "Glass Spire", layoutDescription: "A tower of clear stone.", realmId: deep.id });
    regenerateOverworld(table.id, { seed: 1353, realmId: ashlands.id });
    regenerateOverworld(table.id, { seed: 1354, realmId: deep.id });
    createCrossing(table.id, { kind: "sea", fromRealm: "", toRealm: ashlands.id, fromPlace: "Saltmarsh Quay", toPlace: "Cinder Harbour", miles: 420, known: true });
    createCrossing(table.id, { kind: "portal", fromRealm: "", toRealm: deep.id, fromPlace: "Millbrook", toPlace: "Glass Spire", requirement: "a shard of moon glass", known: false });
    realmTables[viewport] = { id: table.id, ashlands: ashlands.id, deep: deep.id, quay: getLocationByName(table.id, "Saltmarsh Quay").id };
  }
}

// Issue 1590: a table with two towns on one map for the kingdoms scenario to
// draw borders round, and a seated player to read them. One per viewport: the
// scenario ends by reading an Azgaar map over the region.
const KINGDOMS_TITLE = "Kingdoms Table";
const kingdomTables = {};
{
  const { upsertCurrentLocation, insertKnownLocation, getLocationByName } = await import("../../src/lib/db/locations.ts");
  const { regenerateOverworld, setOverworldAnchor } = await import("../../src/lib/db/overworld.ts");
  const { insertFaction } = await import("../../src/lib/db/factions.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${KINGDOMS_TITLE} (${viewport})`,
      description: "Two towns and a border between them.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const joined = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in joined) {
      throw new Error(`could not seat the player at ${KINGDOMS_TITLE}: ${joined.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Orla Fenn", class: "ranger", level: 3 }));
    insertKnownLocation({ campaignId: table.id, name: "Redfort", layoutDescription: "A border keep.", realmId: "" });
    upsertCurrentLocation({ campaignId: table.id, name: "Harrowgate", layoutDescription: "A market town.", connections: ["Redfort"], realmId: "" });
    regenerateOverworld(table.id, { seed: 1590, realmId: "" });
    setOverworldAnchor(table.id, getLocationByName(table.id, "Harrowgate").id, { x: 40, y: 34 });
    setOverworldAnchor(table.id, getLocationByName(table.id, "Redfort").id, { x: 56, y: 34 });
    // Somebody to rule a kingdom (factions step 2): the lead names the
    // Crown as Vell's ruler on the map.
    insertFaction(table.id, { name: "the Crown of Vell", goal: "Hold the border", power: 4 });
    insertFaction(table.id, { name: "the Reeve's Men", goal: "Keep the roads", power: 2 });
    kingdomTables[viewport] = table.id;
  }
}

// A table of three whose third player is away (scenario lent-character,
// issue 997): the lead's Ilse, the player's Kara, and Dunmore, whose own
// player never signs in. The lead hands Dunmore to somebody for the night.
// One per viewport: the scenario changes who plays him.
const LENT_TITLE = "The Empty Chair";
const lentTables = {};
{
  const away = world.addUser("away");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${LENT_TITLE} (${viewport})`,
      description: "Three at the table, one of them away tonight.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    for (const user of [player, away]) {
      const seated = campaigns.joinByInviteCode(user.id, campaigns.getCampaignById(table.id).inviteCode);
      if (seated.error) {
        throw new Error(`${user.username} could not join ${table.title}: ${seated.error}`);
      }
    }
    campaigns.setCampaignStatus(table.id, "active");
    const ilse = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Ilse Marrow", class: "cleric", level: 3 }));
    const kara = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Kara Venn", class: "rogue", level: 3 }));
    const dunmore = sheets.createSheet(table.id, away.id, 3, heroInput({ name: "Dunmore", class: "fighter", level: 3 }));
    messages.insertCampaignMessage({
      campaignId: table.id,
      seq: campaigns.allocateSeq(table.id),
      authorType: "dm",
      speech: [],
      content: "Rain on the shutters of the Gilded Heron. Three chairs at the corner table, and a map nobody has unrolled yet.",
    });
    lentTables[viewport] = { id: table.id, ilse: ilse.id, kara: kara.id, dunmore: dunmore.id, away: away.username };
  }
}

// Leaving a table for good (scenario leave-table, issue 997). Two tables per
// viewport. At the first the lead runs an AI table of three and removes
// Dunmore's player, who signs in to find the door shut and then opened
// again. The second belongs to the player, with the lead seated as a guest:
// the only place the scenario's own user can leave from, since the player
// who started a table cannot go yet.
const LEAVE_TITLE = "The Parting Road";
const LEAVE_GUEST_TITLE = "Somebody Else's Hearth";
const leaveTables = {};
{
  const goer = world.addUser("goer");
  setUserPassword(goer.id, await hashPassword(PASSWORD), false);
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${LEAVE_TITLE} (${viewport})`,
      description: "Three on the road, and one of them is not coming back.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, midGameJoinOpen: true },
    });
    const guestTable = campaigns.createCampaign(player.id, {
      title: `${LEAVE_GUEST_TITLE} (${viewport})`,
      description: "The player's own table, with the lead as a guest.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, midGameJoinOpen: true },
    });
    for (const [seat, users] of [[table, [player, goer]], [guestTable, [world.owner]]]) {
      for (const user of users) {
        const seated = campaigns.joinByInviteCode(user.id, campaigns.getCampaignById(seat.id).inviteCode);
        if (seated.error) {
          throw new Error(`${user.username} could not join ${seat.title}: ${seated.error}`);
        }
      }
      campaigns.setCampaignStatus(seat.id, "active");
    }
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Ilse Marrow", class: "cleric", level: 3 }));
    sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Kara Venn", class: "rogue", level: 3 }));
    const dunmore = sheets.createSheet(table.id, goer.id, 3, heroInput({ name: "Dunmore", class: "fighter", level: 3 }));
    sheets.createSheet(guestTable.id, player.id, 3, heroInput({ name: "Kara Venn", class: "rogue", level: 3 }));
    const wren = sheets.createSheet(guestTable.id, world.owner.id, 3, heroInput({ name: "Wren Alder", class: "ranger", level: 3 }));
    for (const [seat, content] of [
      [table, "The road forks at a milestone worn smooth. Three packs lean against it, and the rain has not decided yet."],
      [guestTable, "A fire, a kettle, and a host who keeps the good chair for visitors."],
    ]) {
      messages.insertCampaignMessage({ campaignId: seat.id, seq: campaigns.allocateSeq(seat.id), authorType: "dm", speech: [], content });
    }
    leaveTables[viewport] = {
      id: table.id,
      code: campaigns.getCampaignById(table.id).inviteCode,
      dunmore: dunmore.id,
      goer: goer.username,
      goerId: goer.id,
      guest: { id: guestTable.id, code: campaigns.getCampaignById(guestTable.id).inviteCode, wren: wren.id },
    };
  }
}

for (const user of [world.owner, player, ...tourAccounts]) {
  setUserPassword(user.id, await hashPassword(PASSWORD), false);
}
// A variant human fighter whose stored Dexterity, 8, no longer meets the
// two feats it holds (Skulker on the race, Defensive Duelist on its 4th
// level improvement, both Dexterity 13): an edit keeps a feat the stored
// character held, so one taken off can be put back (PR 381 follow-up).
const HELD_FEATS_NAME = "Sable Quickstep";
const sable = createCharacter(world.owner.id, 4, {
  name: HELD_FEATS_NAME,
  race: "variant_human",
  class: "fighter",
  subclass: "Champion",
  background: "soldier",
  alignment: "N",
  // The standard array, Dexterity 8, and the race's +1 to Strength and Constitution.
  abilities: { str: 16, dex: 8, con: 14, int: 12, wis: 14, cha: 10 },
  maxHp: 36,
  ac: 19,
  acOverride: false,
  speed: 30,
  hitDice: { die: "d10", total: 4, spent: 0 },
  proficiencies: {
    saves: ["str", "con"],
    skills: ["athletics", "intimidation", "perception", "survival", "stealth"],
    expertise: [],
    languages: ["Common", "Dwarvish"],
    tools: ["dice set", "vehicles (land)"],
    armor: ["light", "medium", "heavy", "shields"],
    weapons: ["simple", "martial"],
  },
  equipment: [
    { name: "Longsword", qty: 1, equipped: true },
    { name: "Chain mail", qty: 1, equipped: true },
    { name: "Shield", qty: 1, equipped: true },
  ],
  gold: 10,
  copper: 0,
  feats: ["Skulker", "Defensive Duelist"],
  features: [{ name: "Fighting Style: Defense", source: "choice" }],
  asiChoices: [{ mode: "feat", feat: "Defensive Duelist" }],
  racialChoices: { asi: ["str", "con"], skills: ["stealth"] },
  spellcasting: null,
  notes: "",
});

// A high fantasy table whose fighter has earned level 4 (issues 433, 434):
// the level-up dialog's multiclass list leads with the setting's own
// classes, folds the rest under Other settings, and can be searched.
const levelTable = campaigns.createCampaign(world.owner.id, {
  title: "Level Table",
  description: "A quiet road after a hard fight.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 3,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false, genre: "high_fantasy" },
});
campaigns.setCampaignStatus(levelTable.id, "active");
const leveller = sheets.createSheet(
  levelTable.id,
  world.owner.id,
  3,
  heroInput({ name: "Rook Ashvale", class: "fighter", level: 3, abilities: { str: 15, dex: 13, con: 14, int: 13, wis: 13, cha: 13 } }),
);
getDatabase().prepare(`UPDATE character_sheets SET xp = ? WHERE id = ?`).run(2700, leveller.id);
messages.insertCampaignMessage({
  campaignId: levelTable.id,
  seq: campaigns.allocateSeq(levelTable.id),
  authorType: "dm",
  speech: [],
  content: "The road is quiet now. Rook wipes the blade clean and feels steadier for it.",
});

// Issue #833: a Draconic Bloodline sorcerer saved before Dragon Ancestor was
// a pick, at 6th level with 7th earned. The sheet lists the dragon as owed
// and takes it there; the level-up's pick step offers it too. One table per
// viewport, since the pick is made.
const dragonTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Dragon Table (${viewport})`,
    description: "Scales under the skin, and no dragon named yet.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 6,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, genre: "high_fantasy" },
  });
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(
    table.id,
    world.owner.id,
    6,
    heroInput({ name: "Ysolde Ember", class: "sorcerer", subclass: "Draconic Bloodline", level: 6, abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 17 } }),
  );
  getDatabase().prepare(`UPDATE character_sheets SET xp = ? WHERE id = ?`).run(23000, hero.id);
  dragonTables[viewport] = { id: table.id, hero: hero.id };
}

const { withAsiLedger } = await import("../../src/lib/srd/asi-ledger.ts");
// A rogue past 3rd level with no archetype, who takes one on the sheet
// (scenario 229-late-choices), one table per viewport, since the pick is made;
// and a ranger with 2nd level earned and no component pouch, for the note on
// the spells picked (scenario 230-component-pouch). Its level is not taken.
const lateTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Nameless Rogue (${viewport})`,
    description: "A rogue who never said what kind.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 4,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, genre: "high_fantasy" },
  });
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(
    table.id,
    world.owner.id,
    4,
    heroInput({
      name: "Fen Oakapple", class: "rogue", level: 4, abilities: { str: 8, dex: 17, con: 14, int: 12, wis: 13, cha: 10 },
      features: withAsiLedger([], 1),
      proficiencies: { saves: ["dex", "int"], skills: ["stealth", "acrobatics", "perception", "deception"], expertise: ["stealth", "perception"], languages: ["Common"], tools: ["thieves' tools"], armor: ["light"], weapons: ["simple"] },
    }),
  );
  lateTables[viewport] = { id: table.id, hero: hero.id };
}
const pouchTable = campaigns.createCampaign(world.owner.id, {
  title: "Pouch Table",
  description: "A ranger about to learn a first spell.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 1,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false, genre: "high_fantasy" },
});
campaigns.setCampaignStatus(pouchTable.id, "active");
const unpouched = sheets.createSheet(
  pouchTable.id,
  world.owner.id,
  1,
  heroInput({ name: "Bren", class: "ranger", level: 1, abilities: { str: 12, dex: 16, con: 14, int: 10, wis: 14, cha: 8 }, equipment: [{ name: "Longbow", qty: 1 }] }),
);
getDatabase().prepare(`UPDATE character_sheets SET xp = ? WHERE id = ?`).run(300, unpouched.id);

// Issue #1769: a Pact of the Tome warlock with 6th level earned, who may give
// Repelling Blast up for Book of Ancient Secrets as the level is taken
// (scenario 182-ritual-book), one table per viewport.
const orielSheet = (overrides = {}) =>
  heroInput({
    name: "Oriel Marsh",
    class: "warlock",
    subclass: "The Fiend",
    level: 5,
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 17 },
    features: withAsiLedger(
      ["Pact Boon: Pact of the Tome", "Invocation: Agonizing Blast", "Invocation: Repelling Blast", "Invocation: Devil's Sight"].map((name) => ({ name, source: "choice", classId: "warlock" })),
      1,
    ),
    spellcasting: {
      ability: "cha",
      slots: {},
      known: ["Hex", "Hellish Rebuke", "Hold Person", "Misty Step", "Counterspell", "Fly"],
      prepared: [],
      cantrips: ["Eldritch Blast", "Chill Touch", "Mage Hand"],
    },
    ...overrides,
  });
const ritualTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Ritual Table (${viewport})`,
    description: "A borrowed book with its first pages blank.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 5,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, genre: "high_fantasy" },
  });
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(table.id, world.owner.id, 5, orielSheet());
  getDatabase().prepare(`UPDATE character_sheets SET xp = ? WHERE id = ?`).run(14000, hero.id);
  ritualTables[viewport] = { id: table.id, hero: hero.id };
}
// The same warlock in the library with the book held and its two written, for
// the builder.
const ritualist = orielSheet({ name: "Oriel of the Shelf" });
ritualTables.library = createCharacter(world.owner.id, 5, {
  ...ritualist,
  features: ritualist.features.map((feature) => (feature.name === "Invocation: Repelling Blast" ? { ...feature, name: "Invocation: Book of Ancient Secrets" } : feature)),
  featChoices: { "Book of Ancient Secrets": { spells: ["Find Familiar", "Comprehend Languages"] } },
  spellcasting: { ...ritualist.spellcasting, spellbook: ["Find Familiar", "Comprehend Languages"] },
}).id;

// A College of Lore bard who has earned 10th level (issue #570, CLS-21): the
// level-up dialog's spell step offers Magical Secrets' two spells from any
// class as their own group. The two Additional Magical Secrets took at 6th
// (haste, counterspell) are already held, so the group is Magical Secrets'.
const secretsTable = campaigns.createCampaign(world.owner.id, {
  title: "Secrets Table",
  description: "A library of borrowed songs.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 9,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false, genre: "high_fantasy" },
});
campaigns.setCampaignStatus(secretsTable.id, "active");
sheets.createSheet(
  secretsTable.id,
  world.owner.id,
  9,
  heroInput({
    name: "Wren Lark",
    class: "bard",
    subclass: "College of Lore",
    level: 9,
    abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 },
    // Both improvements bard 4th and 8th give, taken.
    features: withAsiLedger([], 2),
    spellcasting: {
      ability: "cha",
      slots: {},
      known: [
        "Charm Person", "Cure Wounds", "Healing Word", "Faerie Fire", "Heroism", "Thunderwave", "Sleep",
        "Hold Person", "Invisibility", "Shatter", "Hypnotic Pattern", "Dispel Magic", "Haste", "Counterspell",
      ],
      prepared: [],
      cantrips: ["Vicious Mockery", "Minor Illusion", "Mage Hand"],
    },
  }),
  null,
  { xp: 64000 },
);
messages.insertCampaignMessage({
  campaignId: secretsTable.id,
  seq: campaigns.allocateSeq(secretsTable.id),
  authorType: "dm",
  speech: [],
  content: "The archive's last door opens. Wren reads a verse no bard was ever taught.",
});

// The lead runs the server too, for the admin settings (issue 255).
setUserAdmin(world.owner.id, true);

// A table a person runs, with a goblin on its board, per viewport (issue
// #471): the DM's token menu sets a condition, deals damage and teleports
// through the one tool each of those intents has.
const directed = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Directed Table (${viewport})`,
      description: "A table whose storyteller is a person at the table.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    // Seated in the lobby: a table in play turns a newcomer away, and the
    // join used to fail here unseen, leaving Ilse's player outside the table.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the directed table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Ilse Marr", class: "fighter", level: 3 }));
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the directed table's fight did not start: ${started.error}`);
    }
    // An open field, the goblin and the hero apart from each other.
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [goblin] = encounterRows.listEnemies(encounter.id);
    // Clear of the initiative strip along the board's top edge.
    for (const [token, x] of maps.listTokens(board.id).map((entry) => [entry, entry.refId === goblin.id ? 6 : 2])) {
      maps.moveToken(token.id, x, 6, 0);
    }
    directed[viewport] = { id: table.id, goblin: goblin.id };
  }
}

// A table a person runs, in a fight, for the GM's table tools (the fight
// tracker, the timer, the standby screen and the TV view's ribbon), per
// viewport: its own table, so a timer or a lowered standby screen left by a
// failed run never reaches another scenario's board.
const gmTools = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `GM Tools Table (${viewport})`,
      description: "A table whose storyteller is a person at the table, mid-fight.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the GM tools table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Ilse Marr", class: "fighter", level: 3 }));
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 2 }] },
    });
    if (!started.ok) {
      throw new Error(`the GM tools table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    gmTools[viewport] = { id: table.id, hero: hero.id, goblins: encounterRows.listEnemies(encounter.id).map((enemy) => enemy.id) };
    // The first goblin's nerve has failed, for the GM to see and to steady.
    encounterRows.setEnemyBroken(gmTools[viewport].goblins[0], true);
  }
}

// A table the lead runs, with the GM's prep on it (scenario story-prep):
// a hidden card the story waits on with one clue, a faction with a clock
// half full, and a quest with a clock of its own. One per viewport, since
// the scenario fills a clock and gives a clue.
const storyPrep = {};
{
  const { insertBeat } = await import("../../src/lib/db/workshop-beats.ts");
  const { insertStoryClue } = await import("../../src/lib/db/story-clues.ts");
  const { insertStoryClock } = await import("../../src/lib/db/story-clocks.ts");
  const { insertFaction } = await import("../../src/lib/db/factions.ts");
  const { insertQuest } = await import("../../src/lib/db/quests.ts");
  const { getDatabase: storyDb } = await import("../../src/lib/db/core.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Story Prep Table (${viewport})`,
      description: "A table its GM prepared with secrets, clues and clocks.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 2,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the story prep table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Wren Ashby", class: "rogue", level: 2 }));
    const card = (kind, title) => {
      const made = insertBeat(table.id, { kind, title, body: "", links: {}, edges: [], routes: {}, x: 0, y: 0 });
      if ("error" in made) throw new Error(made.error);
      return made;
    };
    const secret = card("secret", "The reeve sold the miller's daughter");
    const confront = card("event", "Confront the reeve");
    storyDb().prepare(`UPDATE workshop_beats SET edges_json = ? WHERE id = ?`).run(JSON.stringify([confront.id]), secret.id);
    insertStoryClue(table.id, { revelationId: secret.id, text: "A torn page in the reeve's ledger", target: null });
    const cult = insertFaction(table.id, { name: "The River Cult", goal: "Wake the drowned god" });
    const quest = insertQuest({ campaignId: table.id, title: "Find the miller's daughter" });
    const ritual = insertStoryClock(table.id, { name: "The ritual at the weir", segments: 4, attachKind: "faction", attachId: cult.id, fills: "the dead rise in the churchyard.", pace: "manual", filled: 2 });
    insertStoryClock(table.id, { name: "The trail goes cold", segments: 6, attachKind: "quest", attachId: quest.id, fills: "she is taken downriver.", pace: "day" });
    storyPrep[viewport] = { id: table.id, secret: secret.id, ritual: ritual.id };
  }
}

// A table the GM runs, with a world that moves (scenario living-world): the
// party in Millbrook, Fairhaven one road away, and a faction to hold it.
// One per viewport, since the scenario changes a place and shares news.
const livingWorld = {};
{
  const { insertFaction } = await import("../../src/lib/db/factions.ts");
  const { upsertCurrentLocation, insertKnownLocation, setLocationLinks } = await import("../../src/lib/db/locations.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Living World Table (${viewport})`,
      description: "A table whose world changes while the party is away.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 2,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the living world table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Wren Ashby", class: "rogue", level: 2 }));
    const millbrook = upsertCurrentLocation({ campaignId: table.id, name: "Millbrook", connections: ["Fairhaven"] });
    setLocationLinks(millbrook.id, { ambience: { bed: "town", music: "" } });
    const fairhaven = insertKnownLocation({ campaignId: table.id, name: "Fairhaven", connections: ["Millbrook"] });
    setLocationLinks(fairhaven.id, { ambience: { bed: "town", music: "" } });
    // A rank of grievance, so the party's doing lands one (who did it).
    const ironHand = insertFaction(table.id, { name: "The Iron Hand", goal: "Take the river valley", power: 3, ranks: [{ id: "wanted", at: -2, name: "Wanted" }] });
    livingWorld[viewport] = { id: table.id, millbrook: millbrook.id, fairhaven: fairhaven.id, ironHand: ironHand.id };
  }
}

// A table the lead runs with a ranked faction and a god (scenario
// faction-ranks, src/lib/dm/faction-ranks-logic.ts): the party stands at +2
// with the Reed Court, one step short of Sworn Blade, whose member keeps a
// smithy; the Morning Lord has nobody worshipping it yet. One per viewport,
// since the scenario moves standing and names a patron.
const factionRanks = {};
{
  const { insertFaction } = await import("../../src/lib/db/factions.ts");
  const { createNpcFromDraft } = await import("../../src/lib/db/npcs.ts");
  const { blankDraft } = await import("../../src/lib/npcs/forge.ts");
  const { insertShop } = await import("../../src/lib/db/shops.ts");
  const { getParty, setParty } = await import("../../src/lib/db/party.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Faction Ranks Table (${viewport})`,
      description: "A table with a ranked faction and a god.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 2,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the faction ranks table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const wren = sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Wren Ashby", class: "rogue", level: 2 }));
    const court = insertFaction(table.id, {
      name: "The Reed Court",
      blurb: "Ferrymen and toll-keepers of the fens.",
      goal: "Own every crossing on the river",
      ranks: [
        { id: "wanted", at: -3, name: "Wanted", priceShift: 50 },
        { id: "friend", at: 1, name: "Friend of the Court", priceShift: -10 },
        {
          id: "blade",
          at: 3,
          name: "Sworn Blade",
          title: "Blade",
          priceShift: -20,
          stock: [{ name: "Reed-court longsword", priceCp: 2000 }],
          gift: { name: "Reed signet", priceCp: 500 },
          hook: "The Court asks its Blades to escort a barge through the fens.",
          blessing: { name: "Reed-blessed", modifiers: [{ field: "save", mode: "add", value: 1 }] },
        },
      ],
    });
    const god = insertFaction(table.id, {
      name: "The Morning Lord",
      blurb: "The sun that rises over the fens.",
      kind: "deity",
      values: { honours: ["laid_to_rest", "mercy"], abhors: ["necromancy"] },
      ranks: [{ id: "devout", at: 2, name: "Devout", title: "Dawnsworn", blessing: { name: "Dawn's Grace", modifiers: [{ field: "save", mode: "add", value: 1 }] } }],
    });
    const keeper = createNpcFromDraft(table.id, { ...blankDraft(), name: "Wendel Reedsmith", factionId: court.id });
    insertShop(table.id, { name: "Reedside Arms", keeperNpcId: keeper.id, kind: "smith", markup: 1, stock: [{ itemName: "Dagger", qty: 3, priceCp: 200, note: "" }] });
    setParty(table.id, { ...getParty(table.id), reputation: { [court.id]: 2 } });
    factionRanks[viewport] = { id: table.id, court: court.id, god: god.id, wren: wren.id };
  }
}

// A god two of the party name as patron, on a table of its own per viewport
// (scenario god-favour-private): the player's Wren stands at +2 and holds its
// first rank, another player's Tamsin at +1. The lead runs the table.
const godFavour = {};
{
  const { insertFaction } = await import("../../src/lib/db/factions.ts");
  const { getParty, setParty } = await import("../../src/lib/db/party.ts");
  const other = world.addUser("faithful");
  setUserPassword(other.id, await hashPassword(PASSWORD), false);
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `God Favour Table (${viewport})`,
      description: "A table where two characters follow one god.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 2,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    for (const user of [player, other]) {
      const seated = campaigns.joinByInviteCode(user.id, campaigns.getCampaignById(table.id).inviteCode);
      if ("error" in seated) {
        throw new Error(`could not seat a player at the god favour table: ${seated.error}`);
      }
    }
    campaigns.setCampaignStatus(table.id, "active");
    const wren = sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Wren Ashby", class: "cleric", level: 2 }));
    const tamsin = sheets.createSheet(table.id, other.id, 2, heroInput({ name: "Tamsin Vole", class: "paladin", level: 2 }));
    const god = insertFaction(table.id, {
      name: "The Morning Lord",
      blurb: "The sun that rises over the fens.",
      kind: "deity",
      values: { honours: ["laid_to_rest", "mercy"], abhors: ["necromancy"] },
      ranks: [
        { id: "devout", at: 2, name: "Devout", title: "Dawnsworn", blessing: { name: "Dawn's Grace", modifiers: [{ field: "save", mode: "add", value: 1 }] } },
        { id: "herald", at: 4, name: "Herald of Dawn", gift: { name: "Sunlit censer", priceCp: 500 } },
        { id: "chosen", at: 5, name: "Chosen of Morning" },
      ],
    });
    setParty(table.id, {
      ...getParty(table.id),
      patrons: { [wren.id]: god.id, [tamsin.id]: god.id },
      favour: { [wren.id]: { [god.id]: 2 }, [tamsin.id]: { [god.id]: 1 } },
    });
    godFavour[viewport] = { id: table.id, god: god.id, wren: wren.id, tamsin: tamsin.id, other: other.username };
  }
}

// A fight opened from farther off than any board holds, per viewport (issue
// 741): it threw after the map was written and left a black board.
const longOpening = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Long Opening (${viewport})`,
      description: "A table whose fight opened two hundred feet off.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the long opening table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Ilse Marr", class: "fighter", level: 3 }));
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 2 }], distanceFeet: 200 },
    });
    if (!started.ok) {
      throw new Error(`the long opening table's fight did not start: ${started.error}`);
    }
    longOpening[viewport] = table.id;
  }
}

// One table in two languages, per viewport: the lead reads English and the
// player Chinese, on a paid model the lead has not yet let translate
// (src/lib/dm/story-translation.ts). One passage and one of the player's own
// lines are already in both languages; the older passage is not. The model's
// address is a name that can never resolve, so nothing leaves the machine.
const storyLanguages = {};
{
  const { saveTranslation, setStoryReader } = await import("../../src/lib/db/message-translations.ts");
  const { contentHash } = await import("../../src/lib/story-translation-logic.ts");
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  // "board" is the same table in a fight, where the chronicle beside the
  // board is what is read in place of the transcript.
  for (const viewport of ["desktop", "phone", "board"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Two Languages (${viewport})`,
      description: "A gate, a cold hall, and two languages at the table.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the two languages table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const orla = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Orla Fenn", class: "ranger", level: 3 }));
    const wei = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Li Wei", class: "fighter", level: 3 }));
    const { settings_json: stored } = getDatabase().prepare(`SELECT settings_json FROM campaigns WHERE id = ?`).get(table.id);
    getDatabase()
      .prepare(`UPDATE campaigns SET settings_json = ? WHERE id = ?`)
      .run(JSON.stringify({ ...JSON.parse(stored), textProvider: "custom", customBaseUrl: "https://models.invalid/v1", customApiKey: "none" }), table.id);
    setStoryReader(table.id, player.id, { locale: "zh", chosen: true, browser: ["zh"] });
    const tell = (content, extra) => messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), content, ...extra });
    tell("Rain has fallen on the pass since noon.", { authorType: "dm", speech: [] });
    const passage = tell("The gate groans open. Beyond it lies a cold hall.", { authorType: "dm", speech: [] });
    saveTranslation(passage.id, "zh", contentHash(passage.content), "大门吱呀一声打开了，门后是一座寒冷的大厅。");
    tell("I raise my lantern and step inside.", {
      authorType: "player",
      userId: player.id,
      characterId: wei.id,
      original: { content: "我举起提灯，走了进去。", locale: "zh" },
    });
    if (viewport === "board") {
      const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
        name: "start_encounter",
        args: { enemies: [{ monster: "goblin", count: 1 }] },
      });
      if (!started.ok) {
        throw new Error(`the two languages fight did not start: ${started.error}`);
      }
    }
    // A card the lead played: the Hand's own English, which no model
    // translates and each screen puts into its reader's words.
    tell("I cast Cure Wounds on Li Wei using a level 1 slot.", {
      authorType: "player",
      userId: world.owner.id,
      characterId: orla.id,
      intent: { card: "spell", spell: "Cure Wounds", slotLevel: 1, targetKind: "ally", targetId: wei.id, targetName: "Li Wei" },
    });
    storyLanguages[viewport] = { id: table.id };
  }
}

// A fight opened inside a building, per viewport (issue 743): the table's own
// ground is a field, the hero stands in a house with a door and two windows,
// and the goblins are in the yard to the east.
const fightInBuilding = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Fight In A Building (${viewport})`,
      description: "A table whose fight opened with the party behind walls.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the building table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Ilse Marr", class: "fighter", level: 3 }));
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 2 }], building: { enemySide: "east", openings: 3 } },
    });
    if (!started.ok) {
      throw new Error(`the building table's fight did not start: ${started.error}`);
    }
    fightInBuilding[viewport] = table.id;
  }
}

// Fights opened for a long shot, per viewport: the archer 120 feet from the
// goblins on a board of thirty-odd squares, and 200 on one of nearly fifty.
const wideFight = { near: {}, far: {} };
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  for (const viewport of ["desktop", "phone"]) {
    for (const [reach, distanceFeet] of [["near", 120], ["far", 200]]) {
      const table = campaigns.createCampaign(world.owner.id, {
        title: `Long Shot ${distanceFeet} (${viewport})`,
        description: "A table whose fight opened across open ground.",
        theme: "high-fantasy",
        maxPlayers: 6,
        startingLevel: 3,
        difficulty: "normal",
        gameSettings: { ttsEnabled: false, dmMode: "human" },
      });
      const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
      if ("error" in seated) {
        throw new Error(`could not seat the player at the long shot table: ${seated.error}`);
      }
      campaigns.setCampaignStatus(table.id, "active");
      sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Tamsin Reed", class: "ranger", level: 3 }));
      const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
        name: "start_encounter",
        args: { enemies: [{ monster: "goblin", count: 2 }], distanceFeet, scene: "plains" },
      });
      if (!started.ok) {
        throw new Error(`the long shot table's fight did not start: ${started.error}`);
      }
      wideFight[reach][viewport] = table.id;
    }
  }
}

// A person's table where two goblins act before the hero, per viewport
// (table function audit 2026-10-26, T11 and T09): the goblins win
// initiative, so the fight opens held for their turns, and the second is
// kept off the board. The DM hands the turn on from the Enemy turns banner,
// and corrects the hero's sheet from the console.
const enemyTurns = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Enemy Turn Table (${viewport})`,
      description: "A table whose goblins act first.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    // Seated in the lobby: a table in play turns a newcomer away.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the enemy turn table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Wren Hale", class: "fighter", level: 3 }));
    // The goblins' dice, then the hero's.
    clearDice();
    dice(20, 20, 1);
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 2 }] },
    });
    clearDice();
    if (!started.ok) {
      throw new Error(`the enemy turn table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    if (!encounter.legendary.due?.length) {
      throw new Error("the enemy turn table's goblins are not due first");
    }
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [seen, unseen] = encounterRows.listEnemies(encounter.id);
    for (const [token, x] of maps.listTokens(board.id).map((entry) => [entry, entry.refId === hero.id ? 2 : entry.refId === seen.id ? 6 : 8])) {
      maps.moveToken(token.id, x, 6, 0);
    }
    maps.setTokenHidden(maps.getTokenByRef(board.id, unseen.id).id, true);
    enemyTurns[viewport] = { id: table.id, hero: hero.id, heroName: hero.name, seen: seen.displayName, unseen: unseen.displayName };
  }
}

// Fights with creatures that should not be in them, per viewport (scenario
// take-out-of-fight): a person's table with three goblins, the third already
// hurt, and a table the AI runs for the lead to fix, with two. The scenario
// ends the lead's fight, so the app has one of its own.
const takeOut = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const fielded = async (title, { human, count }) => {
    const table = campaigns.createCampaign(world.owner.id, {
      title,
      description: "A table with one creature too many in its fight.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, ...(human ? { dmMode: "human" } : {}) },
    });
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Wren Hale", class: "fighter", level: 3 }));
    // The goblins' initiative, then the hero's, who acts first.
    clearDice();
    dice(4, 4, 4, 20);
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count }] },
    });
    clearDice();
    if (!started.ok) {
      throw new Error(`the fight of ${title} did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const foes = encounterRows.listEnemies(encounter.id);
    maps.moveToken(maps.getTokenByRef(board.id, hero.id).id, 3, 9, 0);
    foes.forEach((foe, index) => maps.moveToken(maps.getTokenByRef(board.id, foe.id).id, 6 + index * 3, 6, 0));
    return { id: table.id, foes: foes.map((foe) => ({ id: foe.id, name: foe.displayName, maxHp: foe.maxHp })) };
  };
  for (const viewport of ["desktop", "phone"]) {
    const gm = await fielded(`Take Out Table (${viewport})`, { human: true, count: 3 });
    encounterRows.patchEnemyHp(gm.foes[2].id, gm.foes[2].maxHp - 2, "alive");
    takeOut[viewport] = {
      gm,
      lead: await fielded(`Take Out Lead Table (${viewport})`, { human: false, count: 2 }),
      leadApp: await fielded(`Take Out Lead Table (${viewport}, app)`, { human: false, count: 2 }),
    };
  }
}

// A person's horror table in a fight with a monster the genre presents as a
// person, per viewport: The Good Doctor fights as a werewolf and his token is
// a person until the GM reveals him (reveal_enemy).
const revealTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Reveal Table (${viewport})`,
      description: "A horror table whose doctor is not what he seems.",
      theme: "horror",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", genre: "horror" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the reveal table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Wren Hale", class: "fighter", level: 5 }));
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "werewolf", name: "The Good Doctor", race: "human", gender: "male" }] },
    });
    if (!started.ok) {
      throw new Error(`the reveal table's fight did not start: ${started.error}`);
    }
    revealTables[viewport] = { id: table.id, doctor: "The Good Doctor" };
  }
}

// A person's horror table in a fight with a villain planned ahead in the
// Cast, per viewport: Sister Anne has a stat block to fight with and a face
// painted for her, and the table has neither met her nor heard her name. The
// face stands in for one the image model painted: a picture the tree
// already ships, so the scenario needs no image backend.
const castPortraitTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const npcs = await import("../../src/lib/db/npcs.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { normalizeNpcDraft } = await import("../../src/lib/npcs/forge.ts");
  // A Cast portrait is a path under /uploads (src/lib/uploads.ts), so the
  // stand-in is copied to where a painted or uploaded face is kept.
  const portrait = "/uploads/seeded-cast-portrait.webp";
  const publicDir = path.resolve(import.meta.dirname, "../../public");
  fs.mkdirSync(path.join(publicDir, "uploads"), { recursive: true });
  fs.copyFileSync(path.join(publicDir, "assets/placeholders/npc/horror-priest.webp"), path.join(publicDir, portrait));
  // A second person, registered through the AI GM's own door (upsertNpc: a
  // name and a look, no stat block) and fielded under his name.
  const namedPortrait = "/uploads/seeded-cast-portrait-named.webp";
  fs.copyFileSync(path.join(publicDir, "assets/placeholders/npc/horror-cult-elder.webp"), path.join(publicDir, namedPortrait));
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Cast Portrait Table (${viewport})`,
      description: "A horror table whose sister was painted before the fight.",
      theme: "horror",
      maxPlayers: 6,
      startingLevel: 8,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", genre: "horror" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the cast portrait table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, player.id, 8, heroInput({ name: "Wren Hale", class: "fighter", level: 8 }));
    const draft = normalizeNpcDraft({ name: "Sister Anne", attitude: "hostile", statBlock: "werewolf", race: "elf", gender: "Female" });
    if (!("draft" in draft)) {
      throw new Error(`the cast portrait table's villain was refused: ${draft.error}`);
    }
    const anne = npcs.createNpcFromDraft(table.id, draft.draft);
    npcs.setNpcPortrait(anne.id, portrait);
    const malk = npcs.upsertNpc({ campaignId: table.id, name: "Brother Malk", attitude: "hostile", race: "human", gender: "Male" });
    npcs.setNpcPortrait(malk.id, namedPortrait);
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "Sister Anne" }, { monster: "cultist", name: "Brother Malk" }] },
    });
    if (!started.ok) {
      throw new Error(`the cast portrait table's fight did not start: ${started.error}`);
    }
    const fielded = encounterRows.listEnemies(encounterRows.getActiveEncounter(table.id).id);
    const enemy = fielded.find((entry) => entry.npcId === anne.id);
    if (!enemy) {
      throw new Error("Sister Anne did not join the fight as her Cast record");
    }
    const named = fielded.find((entry) => entry.npcId === malk.id);
    if (!named) {
      throw new Error("Brother Malk, fielded under his name, did not join the fight as his Cast record");
    }
    castPortraitTables[viewport] = { id: table.id, name: "Sister Anne", npcId: anne.id, enemyId: enemy.id, portrait, namedEnemyId: named.id, namedPortrait };
  }
}

// A person's table in a fight where two combatants are in another form, per
// viewport: a druid with a portrait of her own who went into the fight as a
// wolf (Wild Shape), and an ogre a Polymorph turned into a goat. The ogre's
// swap is the two writes the cast makes on a failed save
// (src/lib/dm/enemy-polymorph.ts), so the seed rolls no save and holds no
// turn. The portrait stands in for an uploaded one, as the Cast's does above.
const formTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { writeEnemyForm } = await import("../../src/lib/db/enemy-form.ts");
  const { beastEnemyStats } = await import("../../src/lib/dm/enemy-polymorph-logic.ts");
  const { layOnEnemy } = await import("../../src/lib/dm/spell-riders.ts");
  const { findBeastForm } = await import("../../src/lib/srd/beast-forms.ts");
  const portrait = "/uploads/seeded-druid-portrait.webp";
  const publicDir = path.resolve(import.meta.dirname, "../../public");
  fs.mkdirSync(path.join(publicDir, "uploads"), { recursive: true });
  fs.copyFileSync(path.join(publicDir, "assets/placeholders/npc/horror-priest.webp"), path.join(publicDir, portrait));
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Form Table (${viewport})`,
      description: "A table whose druid fights as a wolf and whose ogre was turned into a goat.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 4,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the form table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const druid = sheets.createSheet(table.id, player.id, 4, heroInput({ name: "Wren Hale", class: "druid", level: 4, portrait: { url: portrait } }));
    // A second hero, so one ogre is within the party's budget.
    sheets.createSheet(table.id, world.owner.id, 4, heroInput({ name: "Kell Brand", class: "fighter", level: 4 }));
    const gm = { kind: "human", userId: world.owner.id };
    const shaped = await invokeEngine(campaigns.getCampaignById(table.id), gm, {
      name: "use_resource",
      args: { characterId: druid.id, resource: "Wild Shape", form: "wolf" },
    });
    if (!shaped.ok) {
      throw new Error(`the form table's druid did not take the wolf's shape: ${shaped.error}`);
    }
    const started = await invokeEngine(campaigns.getCampaignById(table.id), gm, {
      name: "start_encounter",
      args: { enemies: [{ monster: "ogre" }] },
    });
    if (!started.ok) {
      throw new Error(`the form table's fight did not start: ${started.error}`);
    }
    const [ogre] = encounterRows.listEnemies(encounterRows.getActiveEncounter(table.id).id);
    writeEnemyForm(ogre.id, beastEnemyStats(findBeastForm("goat"), ogre.stats, "Polymorph", { ac: ogre.ac, maxHp: ogre.maxHp, currentHp: ogre.currentHp }));
    if (!layOnEnemy(ogre.id, [["polymorphed", { rounds: 600, spell: "Polymorph" }]]).length) {
      throw new Error("the form table's ogre did not take the polymorphed condition");
    }
    formTables[viewport] = { id: table.id, druidId: druid.id, enemyId: ogre.id, portrait };
  }
}

// A warlock whose imp has its own figure on the board, per viewport (scenario
// pet-token): the AI runs the table and it is the warlock's turn, the imp at
// her heel and a goblin across an open floor. The app run has its own, since
// the scenario walks the imp off and names it.
const petTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { petRef } = await import("../../src/lib/battlemap/pet-ref.ts");
  const gm = { kind: "human", userId: world.owner.id };
  const summoned = async (title) => {
    const table = campaigns.createCampaign(world.owner.id, {
      title,
      description: "A table whose warlock's imp flies on its own.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(table.id, "active");
    const ode = sheets.createSheet(table.id, world.owner.id, 5, heroInput({
      name: "Ode Marrow",
      class: "warlock",
      level: 5,
      gold: 100,
      portrait: { url: "/assets/placeholders/npc/horror-priest.webp" },
      spellcasting: { ability: "cha", slots: { 3: { max: 2, used: 0 } }, known: ["Find Familiar"], prepared: [], cantrips: [] },
    }));
    sheets.patchSheet(ode.id, { features: [{ name: "Pact Boon: Pact of the Chain", source: "class" }] });
    const bound = await invokeEngine(campaigns.getCampaignById(table.id), gm, { name: "cast_buff", args: { characterId: ode.id, spell: "Find Familiar", variant: "fiend imp", ritual: true } });
    if (!bound.ok) {
      throw new Error(`the imp of ${title} was not bound: ${bound.error}`);
    }
    clearDice();
    dice(1, 20);
    const started = await invokeEngine(campaigns.getCampaignById(table.id), gm, { name: "start_encounter", args: { enemies: [{ monster: "goblin", count: 1 }] } });
    clearDice();
    if (!started.ok) {
      throw new Error(`the fight of ${title} did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    maps.moveToken(maps.getTokenByRef(board.id, ode.id).id, 3, 6, 0);
    maps.moveToken(maps.getTokenByRef(board.id, encounterRows.listEnemies(encounter.id)[0].id).id, 12, 6, 0);
    maps.moveToken(maps.getTokenByRef(board.id, petRef(ode.id, sheets.getSheetById(ode.id).pets[0].name)).id, 3, 5, 0);
    return { id: table.id, title, hero: ode.name, heroId: ode.id };
  };
  for (const viewport of ["desktop", "phone"]) {
    petTables[viewport] = { web: await summoned(`Familiar Table (${viewport})`), app: await summoned(`Familiar Table (${viewport}, app)`) };
  }
}

// A person's table in a fight, per viewport (issue #621): one goblin on an
// open board, its action unspent, for the Monster Hand's Dash, Disengage
// and Dodge cards and the roster's "N ft left · Dashed".
const enemyMoves = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Enemy Moves Table (${viewport})`,
      description: "A table whose goblin can run.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the enemy moves table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Ash Merrow", class: "fighter", level: 3 }));
    // The goblin's die, then the hero's: the hero acts first, and the
    // goblin's turn is still to come with its action unspent.
    clearDice();
    dice(1, 20);
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    clearDice();
    if (!started.ok) {
      throw new Error(`the enemy moves table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [goblin] = encounterRows.listEnemies(encounter.id);
    for (const [token, x] of maps.listTokens(board.id).map((entry) => [entry, entry.refId === hero.id ? 2 : 9])) {
      maps.moveToken(token.id, x, 6, 0);
    }
    enemyMoves[viewport] = { id: table.id, goblin: goblin.id, goblinName: goblin.displayName };
  }
}

// Issue #502, one ruleset: a wizard saved as the 2024 Goliath with the
// 2024-only Elementalism among her cantrips (her sheet says it is not cast
// here; her builder says she now has the 2014 Goliath's traits), an Orc
// whose Primal Intuition picks from its seven skills, and an apothecary,
// whose shelf names how magic is priced.
const REVISED_NAME = "Ysolde Marrow";
const ysolde = createCharacter(world.owner.id, 3, {
  name: REVISED_NAME,
  race: "srd-2024-goliath",
  class: "wizard",
  subclass: "",
  background: "sage",
  alignment: "N",
  abilities: { str: 14, dex: 12, con: 14, int: 15, wis: 10, cha: 8 },
  maxHp: 20,
  ac: 11,
  acOverride: false,
  speed: 30,
  hitDice: { die: "d6", total: 3, spent: 0 },
  proficiencies: {
    saves: ["int", "wis"],
    skills: ["arcana", "history", "athletics", "investigation"],
    expertise: [],
    languages: ["Common", "Giant", "Draconic", "Elvish"],
    tools: [],
    armor: [],
    weapons: ["daggers", "darts", "slings", "quarterstaffs", "light crossbows"],
  },
  equipment: [{ name: "Quarterstaff", qty: 1, equipped: true }],
  gold: 10,
  copper: 0,
  feats: [],
  features: [],
  asiChoices: [],
  spellcasting: {
    ability: "int",
    slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } },
    prepared: ["Shield", "Magic Missile", "Mage Armor", "Misty Step"],
    known: [],
    cantrips: ["Elementalism", "Fire Bolt", "Light"],
    spellbook: ["Shield", "Magic Missile", "Mage Armor", "Sleep", "Misty Step", "Detect Magic", "Find Familiar", "Hold Person"],
  },
  portrait: null,
  notes: "",
  backstory: "",
});
const ORC_NAME = "Grask Ironjaw";
const grask = createCharacter(world.owner.id, 1, {
  name: ORC_NAME,
  race: "orc",
  class: "fighter",
  subclass: "",
  background: "soldier",
  alignment: "CN",
  abilities: { str: 17, dex: 12, con: 15, int: 8, wis: 13, cha: 10 },
  maxHp: 12,
  ac: 16,
  acOverride: false,
  speed: 30,
  hitDice: { die: "d10", total: 1, spent: 0 },
  proficiencies: {
    saves: ["str", "con"],
    skills: ["athletics", "intimidation", "acrobatics", "perception", "survival", "medicine"],
    expertise: [],
    languages: ["Common", "Orc"],
    tools: ["dice set", "vehicles (land)"],
    armor: ["light", "medium", "heavy", "shields"],
    weapons: ["simple", "martial"],
  },
  equipment: [{ name: "Chain mail", qty: 1, equipped: true }],
  gold: 10,
  copper: 0,
  feats: [],
  features: [],
  asiChoices: [],
  spellcasting: null,
  // Primal Intuition's two, as the builder stores them.
  racialChoices: { skills: ["survival", "medicine"] },
  portrait: null,
  notes: "",
  backstory: "",
});
const CURIO_SHOP = "Mother Ilse's Remedies";
const curioTable = campaigns.createCampaign(world.owner.id, {
  title: "Curio Table",
  description: "An apothecary's shop on a wet street.",
  theme: "high-fantasy",
  maxPlayers: 4,
  startingLevel: 3,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
campaigns.setCampaignStatus(curioTable.id, "active");
sheets.createSheet(curioTable.id, world.owner.id, 3, heroInput({ name: "Hale Brisk", class: "fighter", level: 3 }));
{
  const { upsertCurrentLocation } = await import("../../src/lib/db/locations.ts");
  const { handleOpenShop } = await import("../../src/lib/dm/shop-tools.ts");
  upsertCurrentLocation({ campaignId: curioTable.id, name: "Wetmarket" });
  const opened = handleOpenShop(campaigns.getCampaignById(curioTable.id), JSON.stringify({ name: CURIO_SHOP, kind: "apothecary", size: "town" }));
  if (!opened.ok) {
    throw new Error(`could not open ${CURIO_SHOP}: ${JSON.stringify(opened)}`);
  }
}

// NPC advances (issue 501): one table per viewport (the scenario answers
// the advance) where the lead's Kael is open to advances from NPCs and
// Mira's advance waits on his answer, for the offer card, the Bonds switch
// and the romance rung.
const COURTING_TITLE = "Courting Table";
const ADVANCE_LINE = "Walk with me along the river tonight?";
const courtingSheets = await import("../../src/lib/db/sheets.ts");
const courtingNpcs = await import("../../src/lib/db/npcs.ts");
const courtingBonds = await import("../../src/lib/db/relationships.ts");
const courting = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `${COURTING_TITLE} (${viewport})`,
    description: "A ferry crossing at dusk, and someone who has been waiting to say something.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: {},
  });
  campaigns.setCampaignStatus(table.id, "active");
  const kael = courtingSheets.createSheet(
    table.id,
    world.owner.id,
    3,
    heroInput({ name: "Kael Ashvale", class: "bard", level: 3, gender: "Male", attraction: { genders: ["Female"], note: "" }, abilities: { cha: 16 } }),
  );
  courtingSheets.setOpenToAdvances(kael.id, true);
  const mira = courtingNpcs.upsertNpc({
    campaignId: table.id,
    name: "Mira Vell",
    attitude: "friendly",
    trait: "A ferrywoman with a quick laugh",
    location: "the ford",
    gender: "Female",
    attraction: { genders: ["Male"], note: "" },
  });
  const bond = courtingBonds.ensureRelationship({
    campaignId: table.id,
    characterId: kael.id,
    characterName: kael.name,
    subjectKind: "npc",
    subjectName: mira.name,
    subjectId: mira.id,
  });
  courtingBonds.patchRelationship(bond.id, {
    approval: 62,
    memories: [{ kind: "helped", text: "Kael mended her ferry rope in the rain", at: new Date().toISOString() }],
  });
  const advance = itemProposals.insertItemProposal({
    campaignId: table.id,
    turnId: null,
    characterId: kael.id,
    userId: world.owner.id,
    toolName: "romance_advance",
    argsJson: JSON.stringify({
      relationshipId: bond.id,
      subject: mira.name,
      subjectKind: "npc",
      subjectId: mira.id,
      to: "courting",
      note: ADVANCE_LINE,
      madeAtTurn: 0,
      portraitUrl: "",
      look: { gender: "Female", role: "" },
    }),
    summary: `${mira.name} asks to court ${kael.name}`,
    reason: ADVANCE_LINE,
    seq: campaigns.allocateSeq(table.id),
  });
  courting[viewport] = { id: table.id, kael: kael.id, advanceSummary: advance.summary, advanceLine: ADVANCE_LINE };
}

// Companion conscience (issue 503): one table per viewport (the scenario
// moves the ladder), run by the lead as its DM so the scenario records deeds
// through the console the way a DM does. The player's Kael travels with
// Seren Vale, a lawful good paladin of even temper, already uneasy after a
// cruelty she saw.
const CONSCIENCE_TITLE = "Conscience Table";
const conscience = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { companionNpcFor } = await import("../../src/lib/db/companion-npcs.ts");
  const { patchNpcAgency } = await import("../../src/lib/db/npcs.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${CONSCIENCE_TITLE} (${viewport})`,
      description: "A paladin who walks with the party, for now.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    // Seated before the table starts: a started table refuses a code
    // (src/lib/db/campaigns.ts admitsByRow), and the player never sat here.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const kael = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3 }));
    const bot = createCompanionUser("Seren Vale");
    const seren = sheets.createSheet(table.id, bot.id, 3, heroInput({ name: "Seren Vale", class: "paladin", alignment: "LG", level: 3 }));
    sheets.markSheetAsCompanion(seren.id, "party", "Stern, devout, slow to anger and slower to forgive.");
    const row = companionNpcFor(sheets.getSheetById(seren.id));
    patchNpcAgency(row.id, { personality: { drive: 0, diligence: 0, boldness: 0, warmth: 0, empathy: 0, composure: 0 } });
    const cruelty = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "relationship_beat",
      args: { characterId: kael.id, subject: seren.name, beat: "cruelty", note: "Kael kicked a beggar out of the road." },
    });
    if (!cruelty.ok) {
      throw new Error(`the conscience table's first deed was refused: ${cruelty.error}`);
    }
    conscience[viewport] = { id: table.id, kael: kael.id, seren: seren.name };
  }
}

// A romance's own scene (issue 643): one table per viewport, run by the lead
// as its GM, where the player's Kael is courting Lyra Wren, a party
// companion, and the engine has made her ask him for help with something of
// her own. The scenario reads the line on her Bonds row and plays it.
const ROMANCE_PACE_TITLE = "Romance Pace Table";
const romancePace = {};
{
  const { companionNpcFor } = await import("../../src/lib/db/companion-npcs.ts");
  const { patchNpcAgency } = await import("../../src/lib/db/npcs.ts");
  const { ensureRelationship, patchRelationship } = await import("../../src/lib/db/relationships.ts");
  const { writePacing } = await import("../../src/lib/db/romance-pacing.ts");
  const { NO_PACING } = await import("../../src/lib/dm/romance-scene-logic.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${ROMANCE_PACE_TITLE} (${viewport})`,
      description: "A bard who has her own troubles.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const kael = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3 }));
    const bot = createCompanionUser("Lyra Wren");
    const lyra = sheets.createSheet(table.id, bot.id, 3, heroInput({ name: "Lyra Wren", class: "bard", level: 3 }));
    sheets.markSheetAsCompanion(lyra.id, "party", "Bright, restless, quick to laugh.");
    patchNpcAgency(companionNpcFor(sheets.getSheetById(lyra.id)).id, { personality: { drive: 0, diligence: 0, boldness: 0, warmth: 1, empathy: 0, composure: 0 } });
    const bond = ensureRelationship({ campaignId: table.id, characterId: kael.id, characterName: kael.name, subjectKind: "companion", subjectName: lyra.name, subjectId: lyra.id });
    patchRelationship(bond.id, { approval: 80, romance: "courting" });
    writePacing(bond.id, { ...NO_PACING, due: { kind: "asks_help", stage: "courting", rival: "", handed: 0 } });
    romancePace[viewport] = { id: table.id, kael: kael.name, lyra: lyra.name };
  }
}

// Scheming NPCs (issue 501): one table per viewport that the seed's player
// runs as its storyteller, where the lead plays Kael, open to advances, and
// Senna keeps up an act toward him (the ferry ledger), already played up to
// a warmth she does not feel. The scenario reads
// the act on Kael's Bonds row, sees it turn to the truth when an Insight
// from the storyteller's console beats Senna's Deception, reads the act on
// the storyteller's own Bonds tab, and sees a betrayal unmask her. Senna is
// a poor liar by nature, so an Insight beats her soon.
const MASKED_TITLE = "Masked Table";
const maskedNpcs = await import("../../src/lib/db/npcs.ts");
const maskedBonds = await import("../../src/lib/db/relationships.ts");
const { invokeEngine: maskedInvoke } = await import("../../src/lib/dm/invoke.ts");
const masked = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `${MASKED_TITLE} (${viewport})`,
    description: "A river crossing, a friendly ferrywoman, and a ledger someone wants.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  campaigns.setCampaignStatus(table.id, "active");
  const kael = sheets.createSheet(
    table.id,
    world.owner.id,
    3,
    heroInput({ name: "Kael Ashvale", class: "bard", level: 3, gender: "Male", abilities: { wis: 18 } }),
  );
  sheets.setOpenToAdvances(kael.id, true);
  const senna = maskedNpcs.upsertNpc({
    campaignId: table.id,
    name: "Senna Vale",
    attitude: "friendly",
    trait: "A ferrywoman who laughs a little too easily",
    location: "the ford",
    gender: "Female",
    attraction: { genders: ["Male"], note: "" },
  });
  maskedNpcs.patchNpcAgency(senna.id, { personality: { drive: -3, diligence: 0, boldness: 0, warmth: 2, empathy: 3, composure: -3 } });
  const bond = maskedBonds.ensureRelationship({
    campaignId: table.id,
    characterId: kael.id,
    characterName: kael.name,
    subjectKind: "npc",
    subjectName: senna.name,
    subjectId: senna.id,
  });
  maskedBonds.patchRelationship(bond.id, {
    approval: -30,
    memories: [{ kind: "helped", text: "Kael carried her nets up from the water", at: new Date().toISOString() }],
  });
  const started = await maskedInvoke(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
    name: "relationship_scheme",
    args: { action: "start", characterId: kael.id, subject: senna.name, motive: "the ferry ledger" },
  });
  if (!started.ok) {
    throw new Error(`the masked table's act did not start: ${started.error}`);
  }
  // An act starts where she truly stands; this one has been played up over
  // earlier scenes to a warmth she does not feel.
  const acting = maskedBonds.getRelationshipById(bond.id);
  maskedBonds.patchRelationship(bond.id, { pretense: { ...acting.pretense, shown: 40 } });
  masked[viewport] = { id: table.id, kael: kael.id };
}

// Companions leaving (issue 503 Phases 2 and 3): one table per viewport (the
// scenario walks a companion out), run by the lead as its DM. The player's
// Kael travels with Seren Vale, a timid paladin who walks out at a red-line
// atrocity; Tam Hollis, a timid fighter, already walked out earlier, so the
// Gone list stands before the scenario moves anyone. Ilse Marrow, another
// player's character, was close to Tam, and the Gone list says he still
// cares for her (issue 563).
const GONE_TITLE = "Gone Table";
const gone = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { companionNpcFor } = await import("../../src/lib/db/companion-npcs.ts");
  const { patchNpcAgency } = await import("../../src/lib/db/npcs.ts");
  const goneBonds = await import("../../src/lib/db/relationships.ts");
  const friend = world.addUser("friend");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${GONE_TITLE} (${viewport})`,
      description: "A party that has lost one companion and is about to lose another.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", companions: "full" },
    });
    // Seated before the table starts: a started table refuses a code
    // (src/lib/db/campaigns.ts admitsByRow), and the player never sat here.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const kael = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3 }));
    const companion = (name, klass, alignment) => {
      const bot = createCompanionUser(name);
      const sheet = sheets.createSheet(table.id, bot.id, 3, heroInput({ name, class: klass, alignment, level: 3 }));
      sheets.markSheetAsCompanion(sheet.id, "party", "Quiet, and quick to take fright.");
      const row = companionNpcFor(sheets.getSheetById(sheet.id));
      patchNpcAgency(row.id, { personality: { drive: 0, diligence: 0, boldness: -2, warmth: 0, empathy: 0, composure: 0 } });
      return sheet;
    };
    const tam = companion("Tam Hollis", "fighter", "LG");
    const seren = companion("Seren Vale", "paladin", "LG");
    campaigns.joinByInviteCode(friend.id, campaigns.getCampaignById(table.id).inviteCode);
    const ilse = sheets.createSheet(table.id, friend.id, 3, heroInput({ name: "Ilse Marrow", class: "cleric", level: 3 }));
    const close = goneBonds.ensureRelationship({ campaignId: table.id, characterId: ilse.id, characterName: ilse.name, subjectKind: "companion", subjectName: tam.name });
    goneBonds.patchRelationship(close.id, { approval: 70 });
    const left = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "relationship_beat",
      args: { characterId: kael.id, subject: tam.name, beat: "slaving", severity: "atrocity", note: "Kael sold the captives to the slaver's barge." },
    });
    if (!left.ok || left.result.departed !== "Walked out on the party") {
      throw new Error(`the gone table's first departure did not happen: ${left.error ?? JSON.stringify(left.result)}`);
    }
    gone[viewport] = { id: table.id, kael: kael.id, seren: seren.id, serenName: seren.name };
  }
}

// Issue 740: per viewport, a table a person runs with three characters and no
// fight yet, so the console's Start a fight can leave one out.
const FAR_SCOUT_TITLE = "Far Scout Table";
const farScout = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `${FAR_SCOUT_TITLE} (${viewport})`,
    description: "One of the party has gone far ahead along the road.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const seat = (user, name, klass) => {
    campaigns.joinByInviteCode(user.id, campaigns.getCampaignById(table.id).inviteCode);
    return sheets.createSheet(table.id, user.id, 3, heroInput({ name, class: klass, level: 3 }));
  };
  const kael = seat(player, "Kael Ashvale", "rogue");
  const ilse = seat(world.addUser("friend"), "Ilse Marrow", "cleric");
  const cora = seat(world.addUser("friend"), "Cora Vale", "ranger");
  campaigns.setCampaignStatus(table.id, "active");
  farScout[viewport] = { id: table.id, kael: kael.id, ilse: ilse.id, cora: cora.id };
}

// Combat sides (issue 503): per viewport, a table a person runs where two of
// the player's casters each hold an elemental by Conjure Elemental, in a
// fight with a goblin. The scenario ends one concentration and then the
// other (the second under reduced motion), and each elemental's token
// re-rims from the party's colour to the foes'.
const TURNCOAT_TITLE = "Turncoat Table";
const turncoat = {};
const dominate = {};
const pileup = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  // SRD 5.1 slots of a 9th level full caster: 4, 3, 3, 3 and one 5th.
  const slots = Object.fromEntries([4, 3, 3, 3, 1].map((max, index) => [String(index + 1), { max, used: 0 }]));
  const conjurer = (name, cls, ability) =>
    heroInput({
      name,
      class: cls,
      level: 9,
      maxHp: 60,
      abilities: { [ability]: 18, con: 14, dex: 12 },
      equipment: [{ name: "Component pouch", qty: 1 }],
      spellcasting: { ability, slots, known: [], prepared: ["Conjure Elemental"], cantrips: [] },
    });
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${TURNCOAT_TITLE} (${viewport})`,
      description: "Two conjurers, two bound elementals, and a binding that will not hold.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 9,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    // Seated before the table starts: a started table refuses a code
    // (src/lib/db/campaigns.ts admitsByRow), and the player never sat here.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const dm = { kind: "human", userId: world.owner.id };
    const casters = [
      [sheets.createSheet(table.id, player.id, 9, conjurer("Ione Vass", "wizard", "int")), "fire elemental"],
      [sheets.createSheet(table.id, player.id, 9, conjurer("Oswin Reed", "druid", "wis")), "earth elemental"],
    ];
    // Conjure Elemental takes a minute to cast, so out of the fight.
    for (const [caster, variant] of casters) {
      const cast = await invokeEngine(campaigns.getCampaignById(table.id), dm, {
        name: "cast_buff",
        args: { characterId: caster.id, spell: "Conjure Elemental", level: 5, variant },
      });
      if (!cast.ok) {
        throw new Error(`the turncoat table's ${variant} was not conjured: ${cast.error}`);
      }
    }
    const started = await invokeEngine(campaigns.getCampaignById(table.id), dm, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the turncoat table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const elementals = casters.map(([caster, variant]) => {
      const summoned = sheets.listSheets(table.id).find((sheet) => sheet.summon?.casterId === caster.id);
      if (!summoned) {
        throw new Error(`the turncoat table's ${variant} has no sheet`);
      }
      return summoned;
    });
    // The two elementals side by side in the board's middle, each caster
    // beside theirs and the goblin below, where a zoomed-in camera still
    // sees them.
    const cx = Math.floor(board.width / 2);
    const cy = Math.floor(board.height / 2);
    const spots = new Map([
      [casters[0][0].id, [cx - 3, cy]],
      [elementals[0].id, [cx - 1, cy]],
      [elementals[1].id, [cx + 1, cy]],
      [casters[1][0].id, [cx + 3, cy]],
    ]);
    for (const token of maps.listTokens(board.id)) {
      const [x, y] = spots.get(token.refId) ?? [cx, cy + 3];
      maps.moveToken(token.id, x, y, 0);
    }
    for (const elemental of elementals) {
      if (!maps.getTokenByRef(board.id, elemental.id)) {
        throw new Error(`the turncoat table's ${elemental.name} is not on the board`);
      }
    }
    turncoat[viewport] = {
      id: table.id,
      casters: casters.map(([caster]) => caster.id),
      elementals: elementals.map((elemental) => ({ id: elemental.id, name: elemental.name })),
    };
  }

  // Dominate, seeded straight onto the rows (no save dice). At the Dominate
  // Table, which the lead runs, the player's Sela holds an ogre by Dominate
  // Monster (it fights for the party) and an enemy mage holds the player's
  // Bran by Dominate Person (he fights against it). At the Held Table, which
  // the player runs, a mage holds the lead's own Tamsin.
  const fightOn = async (table, dmUserId, enemies) => {
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: dmUserId }, { name: "start_encounter", args: { enemies } });
    if (!started.ok) {
      throw new Error(`the ${table.title}'s fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    // One row across the board's middle, two squares apart.
    const tokens = maps.listTokens(board.id);
    const [cx, cy] = [Math.floor(board.width / 2), Math.floor(board.height / 2)];
    tokens.forEach((token, index) => maps.moveToken(token.id, cx - (tokens.length - 1) + index * 2, cy, 0));
    const place = (refId, dx) => maps.moveToken(maps.getTokenByRef(board.id, refId).id, cx + dx, cy, 0);
    return { rows: encounterRows.listEnemies(encounter.id), place };
  };
  const enemyNamed = (rows, slug) => rows.find((enemy) => enemy.slug === slug) ?? (() => { throw new Error(`no ${slug} in the fight`); })();
  const charmBy = (spell, source) => ({ conditions: ["charmed"], conditionMeta: { charmed: { spell, source } } });
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Dominate Table (${viewport})`,
      description: "An ogre that answers to the wrong voice, and a friend who no longer answers to his own.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 9,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    campaigns.setCampaignStatus(table.id, "active");
    const sela = sheets.createSheet(table.id, player.id, 9, heroInput({ name: "Sela Morrow", class: "wizard", level: 9, maxHp: 50 }));
    const bran = sheets.createSheet(table.id, player.id, 9, heroInput({ name: "Bran Holt", class: "fighter", level: 9, maxHp: 80 }));
    const { rows, place } = await fightOn(table, world.owner.id, [{ monster: "ogre", count: 1 }, { monster: "mage", count: 1 }]);
    const [ogre, mage] = [enemyNamed(rows, "ogre"), enemyNamed(rows, "mage")];
    // The ogre in the board's middle, where a phone's camera sees it.
    [[sela.id, -4], [ogre.id, -1], [bran.id, 2], [mage.id, 4]].forEach(([refId, dx]) => place(refId, dx));
    const ogreCharm = charmBy("Dominate Monster", sela.id);
    encounterRows.patchEnemyConditions(ogre.id, ogreCharm.conditions, ogreCharm.conditionMeta);
    sheets.patchSheet(bran.id, charmBy("Dominate Person", mage.id));
    // Sela opens the fight, whatever the dice said. The order is rolled, and
    // with Bran ahead of both enemies it is his turn, which the GM plays from
    // the party's Hand (gmTurnDominated), so the monsters' hand this table
    // shows was not there on about one seed in four.
    const opening = encounterRows.getActiveEncounter(table.id);
    const fixedOrder = [sela.id, bran.id, ogre.id, mage.id].map((id, index) => ({
      ...opening.order.find((entry) => (entry.characterId ?? entry.enemyId) === id),
      initiative: 20 - index * 5,
    }));
    encounterRows.saveEncounter({ ...opening, order: fixedOrder, turnIndex: 0, turnBudget: null });
    const held = campaigns.createCampaign(player.id, {
      title: `Held Table (${viewport})`,
      description: "A mage's voice in Tamsin's head.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 9,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(held.id).inviteCode);
    campaigns.setCampaignStatus(held.id, "active");
    const tamsin = sheets.createSheet(held.id, world.owner.id, 9, heroInput({ name: "Tamsin Vale", class: "fighter", level: 9, maxHp: 80 }));
    sheets.createSheet(held.id, world.owner.id, 9, heroInput({ name: "Corra Wynd", class: "cleric", level: 9, maxHp: 60 }));
    const { rows: heldRows } = await fightOn(held, player.id, [{ monster: "mage", count: 1 }]);
    sheets.patchSheet(tamsin.id, charmBy("Dominate Person", enemyNamed(heldRows, "mage").id));
    dominate[viewport] = {
      id: table.id,
      ogre: { id: ogre.id, name: ogre.displayName },
      mage: { id: mage.id, name: mage.displayName },
      sela: { id: sela.id, name: sela.name },
      bran: { id: bran.id, name: bran.name },
      heldId: held.id,
      tamsin: { id: tamsin.id, name: tamsin.name },
    };
  }

  // The hover plate under a high-level pile, debuffs and buffs: an ogre
  // prone, restrained, poisoned, frightened by the player's Wren, Hasted,
  // Blessed, invisible and Shielded. Eight rows, more than a page on a phone
  // (four) or a desktop (six): SRD meanings, registry summaries, rounds, a
  // save and a source. The lead runs the table.
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Pileup Table (${viewport})`,
      description: "An ogre that has had a very bad round.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    campaigns.setCampaignStatus(table.id, "active");
    const wren = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Wren Ashby", class: "wizard", level: 5, maxHp: 30 }));
    const { rows, place } = await fightOn(table, world.owner.id, [{ monster: "ogre", count: 1 }]);
    const ogre = enemyNamed(rows, "ogre");
    [[wren.id, -2], [ogre.id, 1]].forEach(([refId, dx]) => place(refId, dx));
    encounterRows.patchEnemyConditions(ogre.id, ["prone", "restrained", "poisoned", "frightened", "hasted", "blessed", "invisible", "shielded"], {
      restrained: { rounds: 2, spell: "Web" },
      frightened: { source: wren.id, spell: "Cause Fear", saveEnds: { ability: "wis", dc: 13 } },
      hasted: { rounds: 10, spell: "Haste" },
      blessed: { rounds: 10, spell: "Bless" },
    });
    pileup[viewport] = { id: table.id, ogre: { id: ogre.id, name: ogre.displayName }, wren: { id: wren.id, name: wren.name } };
  }
}

// A companion inside the party (issue 503 Phases 4 and 6): per viewport, a
// table the lead runs at Turn, where the player's Kael travels with Varn
// Hale, a mercenary cleric who holds the innocent as a red line and is wary
// of Kael. The scenario has Varn refuse Kael a spell, ask his share as a
// fight starts, and then turn on the party where he stands.
const CONDUCT_TITLE = "Conduct Table";
const conduct = {};
{
  const { companionNpcFor } = await import("../../src/lib/db/companion-npcs.ts");
  const { patchNpcAgency } = await import("../../src/lib/db/npcs.ts");
  const { setCompanionValues } = await import("../../src/lib/db/companion-conscience.ts");
  const bonds = await import("../../src/lib/db/relationships.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${CONDUCT_TITLE} (${viewport})`,
      description: "A sellsword priest who does nothing for free.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", companions: "full", companionConscience: "turn" },
    });
    // Seated before the table starts: a started table refuses a code
    // (src/lib/db/campaigns.ts admitsByRow), and the player never sat here.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const kael = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3 }));
    const bot = createCompanionUser("Varn Hale");
    const varn = sheets.createSheet(
      table.id,
      bot.id,
      3,
      heroInput({
        name: "Varn Hale",
        class: "cleric",
        level: 3,
        abilities: { wis: 16, con: 14 },
        spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Cure Wounds"], cantrips: [] },
      }),
    );
    sheets.markSheetAsCompanion(varn.id, "party", "Counts every coin, and every slight.");
    const row = companionNpcFor(sheets.getSheetById(varn.id));
    patchNpcAgency(row.id, { personality: { drive: 0, diligence: 0, boldness: 3, warmth: 0, empathy: 0, composure: -1 } });
    setCompanionValues(row.id, [
      { value: "mercenary", strength: "cares", faction: "" },
      { value: "protects_innocent", strength: "red_line", faction: "" },
    ]);
    const bond = bonds.ensureRelationship({ campaignId: table.id, characterId: kael.id, characterName: kael.name, subjectKind: "companion", subjectName: varn.name });
    bonds.patchRelationship(bond.id, { approval: -20 });
    const fighterBot = createCompanionUser("Brannoc Rusk");
    const brannoc = sheets.createSheet(table.id, fighterBot.id, 3, heroInput({ name: "Brannoc Rusk", class: "fighter", level: 3 }));
    sheets.markSheetAsCompanion(brannoc.id, "party", "Quick to anger, slow to think.");
    const rash = companionNpcFor(sheets.getSheetById(brannoc.id));
    patchNpcAgency(rash.id, { personality: { drive: 0, diligence: 0, boldness: 3, warmth: 0, empathy: 0, composure: -1 } });
    setCompanionValues(rash.id, [{ value: "protects_innocent", strength: "red_line", faction: "" }]);
    conduct[viewport] = { id: table.id, kael: kael.id, kaelName: kael.name, varn: varn.id, varnName: varn.name, brannoc: brannoc.id, brannocName: brannoc.name };
  }
}

// Pacts (issue 503 Phases 5 and 7): per viewport, four tables where the
// lead and the seed's player each play a character beside Seren Vale, a
// lasting companion. "Consent": nobody has said yes to pacts yet, for the
// Bonds switch. "Offer": the lead's Kael said yes and Seren's approach waits
// on his answer alone, for the owner-only card. "Secret": Kael already
// joined Seren's pact, and the player's Brin has eyes too dull to catch a
// quiet scheme, for a secret action and its confirmation. "Reveal": a table
// the lead runs as its DM, where the player's Brin joined Seren's pact and
// holds a secret, and Seren is at her breaking point, so the next long rest
// sets the pact off and the transcript draws the reveal.
const pactTables = { consent: {}, offer: {}, secret: {}, reveal: {} };
{
  const { companionNpcFor } = await import("../../src/lib/db/companion-npcs.ts");
  const { patchNpcAgency } = await import("../../src/lib/db/npcs.ts");
  const { saveConscience } = await import("../../src/lib/db/companion-conscience.ts");
  const { CONTENT } = await import("../../src/lib/dm/conscience-logic.ts");
  const pactsDb = await import("../../src/lib/db/pacts.ts");
  const { replan } = await import("../../src/lib/dm/pacts.ts");
  const { approachSummary, approachWords } = await import("../../src/lib/dm/pact-logic.ts");
  const { declareSecretAction } = await import("../../src/lib/dm/pact-players.ts");
  const pactTable = (kind, viewport, humanDm) => {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Pact ${kind} (${viewport})`,
      description: "A paladin who has seen too much, and a party that may not survive her doubts.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, companions: "full", ...(humanDm ? { dmMode: "human" } : {}) },
    });
    // Seated before the table starts: a started table refuses a code
    // (src/lib/db/campaigns.ts admitsByRow), and the player never sat here.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if (seated.error) {
      throw new Error(`the player could not join ${table.title}: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const bot = createCompanionUser("Seren Vale");
    const seren = sheets.createSheet(table.id, bot.id, 3, heroInput({ name: "Seren Vale", class: "paladin", alignment: "LG", gender: "Female", level: 3 }));
    sheets.markSheetAsCompanion(seren.id, "party", "Stern, devout, and losing faith in the people she walks with.");
    const row = companionNpcFor(sheets.getSheetById(seren.id));
    patchNpcAgency(row.id, { personality: { drive: 0, diligence: 0, boldness: 0, warmth: 0, empathy: 0, composure: 0 } });
    saveConscience(row.id, { ...CONTENT, held: 1, shown: 1 });
    return { table, seren, row };
  };
  const formed = (table, seren, row, members) => {
    const pact = pactsDb.insertPact({ campaignId: table.id, leaderNpcId: row.id, members: [{ kind: "companion", npcId: row.id, name: seren.name, sheetId: seren.id }, ...members], plan: "leave", tactic: null, trigger: "night_watch", createdAt: 0 });
    return pactsDb.savePact(replan(campaigns.getCampaignById(table.id), pact));
  };
  for (const viewport of ["desktop", "phone"]) {
    {
      const { table } = pactTable("Consent", viewport, false);
      const kael = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3, gender: "Male" }));
      sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Brin Hale", class: "fighter", level: 3, gender: "Female" }));
      pactTables.consent[viewport] = { id: table.id, kael: kael.id };
    }
    {
      const { table, seren, row } = pactTable("Offer", viewport, false);
      const kael = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3, gender: "Male" }));
      sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Brin Hale", class: "fighter", level: 3, gender: "Female" }));
      sheets.setOpenToPacts(kael.id, true);
      const pact = pactsDb.savePact({ ...formed(table, seren, row, []), approached: [kael.id] });
      const offer = itemProposals.insertItemProposal({
        campaignId: table.id,
        turnId: null,
        characterId: kael.id,
        userId: world.owner.id,
        toolName: "pact_approach",
        argsJson: JSON.stringify({ pactId: pact.id, recruiter: seren.name, portraitUrl: "", look: { gender: "Female", race: "human", class: "paladin" } }),
        summary: approachSummary(kael.name),
        reason: approachWords(seren.name, pact),
        seq: campaigns.allocateSeq(table.id),
        ownerOnly: true,
      });
      pactTables.offer[viewport] = { id: table.id, kael: kael.id, offerId: offer.id, summary: offer.summary };
    }
    {
      const { table, seren, row } = pactTable("Secret", viewport, false);
      const kael = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Kael Ashvale", class: "rogue", level: 3, gender: "Male", abilities: { dex: 20 } }));
      sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Brin Hale", class: "fighter", level: 3, gender: "Female", abilities: { wis: 1 } }));
      formed(table, seren, row, [{ kind: "player", characterId: kael.id, name: kael.name, userId: world.owner.id, stance: "joined" }]);
      pactTables.secret[viewport] = { id: table.id, kael: kael.id };
    }
    {
      const { table, seren, row } = pactTable("Reveal", viewport, true);
      const brin = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Brin Hale", class: "rogue", level: 3, gender: "Female", abilities: { dex: 20 } }));
      formed(table, seren, row, [{ kind: "player", characterId: brin.id, name: brin.name, userId: player.id, stance: "joined" }]);
      const secret = declareSecretAction(campaigns.getCampaignById(table.id), sheets.getSheetById(brin.id), { kind: "scheme", text: "cut the horses loose before dawn", skill: "stealth" });
      if ("error" in secret || secret.caught) {
        throw new Error(`the reveal table's secret action did not hold: ${JSON.stringify(secret)}`);
      }
      saveConscience(row.id, { ...CONTENT, held: 4, shown: 4 });
      pactTables.reveal[viewport] = { id: table.id, brin: brin.id, secret: "cut the horses loose before dawn" };
    }
  }
}

// A table the player runs, made from their workshop, where the lead joins
// as a player: the workshop's pregens, one ticked "Offer to players" and one
// not (src/lib/db/pregen-offers.ts), for the hero chooser's offered section
// and the confirm sheet's owed picks. Level 4, so a level 1 fighter owes its
// subclass and an improvement there.
const { createWorkshop } = await import("../../src/lib/db/workshops.ts");
const { linkWorkshop } = await import("../../src/lib/db/campaign-workshops.ts");
const { setPregenOffered } = await import("../../src/lib/db/characters.ts");
const OFFER_TITLE = "Offer Table";
const offerTable = campaigns.createCampaign(player.id, {
  title: OFFER_TITLE,
  description: "A table its GM made from a workshop with pregens.",
  theme: "high-fantasy",
  maxPlayers: 6,
  startingLevel: 4,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(offerTable.id).inviteCode);
const offerWorkshop = createWorkshop(player.id, { title: "The Sunken Keep" });
linkWorkshop(offerTable.id, offerWorkshop.id);
const pregenSheet = (name) => ({
  name,
  race: "human",
  class: "fighter",
  subclass: "",
  background: "soldier",
  alignment: "N",
  abilities: { str: 16, dex: 15, con: 14, int: 13, wis: 11, cha: 9 },
  maxHp: 12,
  ac: 18,
  acOverride: false,
  speed: 30,
  hitDice: { die: "d10", total: 1, spent: 0 },
  classes: [],
  hitDicePools: null,
  proficiencies: {
    saves: ["str", "con"],
    skills: ["perception", "survival", "athletics", "intimidation"],
    expertise: [],
    languages: ["Common", "Dwarvish"],
    tools: ["dice set", "vehicles (land)"],
    armor: ["light", "medium", "heavy", "shields"],
    weapons: ["simple", "martial"],
  },
  equipment: [{ name: "Longsword", qty: 1 }, { name: "Chain Mail", qty: 1 }, { name: "Shield", qty: 1 }],
  gold: 10,
  copper: 0,
  feats: [],
  features: [{ name: "Fighting Style: Defense", source: "choice" }],
  asiChoices: [],
  spellcasting: null,
  portrait: { url: "/uploads/seeded-pregen.png" },
  notes: "",
  backstory: "",
});
const offeredPregen = createCharacter(player.id, 1, pregenSheet("Thessaly Brightmoor"), "pc", offerWorkshop.id);
setPregenOffered(player.id, offeredPregen.id, true);
const hiddenPregen = createCharacter(player.id, 1, pregenSheet("Unoffered Orrin"), "pc", offerWorkshop.id);

// Narrator quality (issue #460): an ended table with three AI turns that
// finished, one the guard had to rewrite and one the lead undid a change of,
// for Admin > Usage > Narrator quality and its export. Ended, so no list of
// tables in play or in their lobbies counts it.
const qualityTurnIds = [];
{
  const { createDmTurn, saveDmTurn } = await import("../../src/lib/db/dm-turns.ts");
  const { recordTurnCorrection } = await import("../../src/lib/db/turn-ledger.ts");
  const qualityTable = campaigns.createCampaign(world.owner.id, {
    title: "Quality Table",
    description: "Three turns the narrator ran, for the narrator quality card.",
    theme: "high-fantasy",
    maxPlayers: 4,
    startingLevel: 1,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  campaigns.setCampaignStatus(qualityTable.id, "active");
  for (let index = 0; index < 3; index += 1) {
    const turn = createDmTurn(qualityTable.id, [], "ai");
    turn.status = "done";
    turn.callIndex = 2;
    turn.guard = index === 2 ? { outcome: "rewritten", kinds: ["hit"] } : { outcome: "quiet", kinds: [] };
    saveDmTurn(turn);
    if (index === 1) {
      recordTurnCorrection({ campaignId: qualityTable.id, turnId: turn.id, attribution: "direct", kind: "sheet_undo", tool: "apply_damage", userId: world.owner.id });
    }
    qualityTurnIds.push(turn.id);
  }
  campaigns.setCampaignStatus(qualityTable.id, "ended");
}

// The reason chips (issue #460): a table per viewport whose two passages came
// from finished AI turns, so editing either is a fix the ledger records and
// the strip offers a reason for.
const chipTables = {};
{
  const { createDmTurn, saveDmTurn } = await import("../../src/lib/db/dm-turns.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Chip Table (${viewport})`,
      description: "Two passages the narrator wrote, for the reason chips.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Odile Marsh", class: "fighter", level: 3 }));
    const turnIds = [];
    const messageIds = [];
    for (const content of [
      "The toll keeper squints at the cart and names a price twice what the sign says.",
      "Behind him the gate creaks open a hand's width, and a dog noses through the gap.",
    ]) {
      const turn = createDmTurn(table.id, [], "ai");
      saveDmTurn({ ...turn, status: "done", callIndex: 1 });
      const message = messages.insertCampaignMessage({
        campaignId: table.id,
        seq: campaigns.allocateSeq(table.id),
        authorType: "dm",
        speech: [],
        content,
        dmTurnId: turn.id,
      });
      turnIds.push(turn.id);
      messageIds.push(message.id);
    }
    chipTables[viewport] = { id: table.id, turnIds, messageIds };
  }
}

// Issue 528: a level 9 wizard in a fight, so a hand of thirty-odd cards:
// her spells fold under one Spells card by level (a third-level slot
// already spent), the basic actions under Actions, her gear under Items.
// The table is a person's to run (the player's seat), so the lead plays
// here and steers nothing: it offers no campaign prep (issue 530). One per
// viewport.
const SPELLBOOK_TITLE = "Spellbook Table";
const spellbook = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const slots = Object.fromEntries([4, 3, 3, 3, 1].map((max, index) => [String(index + 1), { max, used: index === 2 ? 1 : 0 }]));
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${SPELLBOOK_TITLE} (${viewport})`,
      description: "A wizard's whole spellbook in one fight.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 9,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    // Seated before the campaign starts: a running one admits no one unless
    // it holds the door open mid-game.
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the spellbook table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const wizard = sheets.createSheet(
      table.id,
      world.owner.id,
      9,
      heroInput({
        name: "Maren Quill",
        class: "wizard",
        level: 9,
        maxHp: 52,
        abilities: { int: 18, con: 14, dex: 14 },
        equipment: [
          { name: "Component pouch", qty: 1 },
          { name: "Quarterstaff", qty: 1, equipped: true },
          { name: "Dagger", qty: 2 },
          { name: "Potion of healing", qty: 2 },
        ],
        spellcasting: {
          ability: "int",
          slots,
          known: [],
          cantrips: ["Fire Bolt", "Ray of Frost", "Mage Hand", "Light", "Minor Illusion"],
          prepared: [
            "Magic Missile", "Shield", "Sleep", "Detect Magic", "Misty Step", "Hold Person", "Scorching Ray", "Fireball",
            "Counterspell", "Lightning Bolt", "Fly", "Greater Invisibility", "Dimension Door", "Ice Storm", "Cone of Cold", "Wall of Force",
          ],
        },
      }),
    );
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the spellbook table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    // Her turn, the order rolled, so a card can be raised (as the combat
    // kit's giveTurn does for the main table).
    const place = encounter.order.findIndex((entry) => entry.characterId === wizard.id);
    if (place < 0) {
      throw new Error("the spellbook table's wizard has no place in the order");
    }
    // No enemy due before her, and the floor hers, as the DM's "Hand on the
    // turn" leaves it.
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(1, encounter.round),
      turnIndex: place,
      turnBudget: null,
      legendary: { ...encounter.legendary, due: [] },
    });
    const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    spellbook[viewport] = { id: table.id, wizard: wizard.id };
  }
}
// Witch Bolt's beam (scenario witch-bolt-hand): per viewport, a
// wizard's turn with the beam already connected to a goblin.
const witchBolt = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `Beam Table (${viewport})`,
      description: "A wizard, a goblin and a beam between them.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the beam table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const wizard = sheets.createSheet(
      table.id,
      world.owner.id,
      5,
      heroInput({
        name: "Sera Vane",
        class: "wizard",
        level: 5,
        maxHp: 32,
        abilities: { int: 18, con: 14, dex: 14 },
        equipment: [{ name: "Component pouch", qty: 1 }],
        spellcasting: {
          ability: "int",
          slots: { 1: { max: 4, used: 1 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } },
          known: [],
          cantrips: ["Fire Bolt"],
          prepared: ["Witch Bolt", "Magic Missile"],
        },
      }),
    );
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the beam table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const place = encounter.order.findIndex((entry) => entry.characterId === wizard.id);
    if (place < 0) {
      throw new Error("the beam table's wizard has no place in the order");
    }
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(2, encounter.round),
      turnIndex: place,
      turnBudget: null,
      legendary: { ...encounter.legendary, due: [] },
    });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    // Last turn's hit, as connectBeam leaves it.
    sheets.patchSheet(wizard.id, { concentratingOn: "Witch Bolt" });
    const [goblin] = encounterRows.listEnemies(encounter.id);
    encounterRows.patchEnemyConditions(goblin.id, ["witch bolt"], { "witch bolt": { spell: "Witch Bolt", source: wizard.id } });
    witchBolt[viewport] = { id: table.id, wizard: wizard.id, goblin: goblin.id };
  }
}
// Flurry of Blows (scenario flurry-card): per viewport, an Open Hand monk's
// turn with the Attack action made, a goblin on either side.
const FLURRY_TITLE = "Flurry Table";
const flurryTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  const { freshBudget } = await import("../../src/lib/dm/action-budget.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${FLURRY_TITLE} (${viewport})`,
      description: "A monk between two goblins.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(table.id, "active");
    const monk = sheets.createSheet(
      table.id,
      world.owner.id,
      5,
      heroInput({
        name: "Isk Tollan",
        class: "monk",
        subclass: "Way of the Open Hand",
        level: 5,
        maxHp: 38,
        abilities: { dex: 18, wis: 16, con: 14 },
        equipment: [],
      }),
    );
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 2 }] },
    });
    if (!started.ok) {
      throw new Error(`the flurry table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const place = encounter.order.findIndex((entry) => entry.characterId === monk.id);
    const round = Math.max(2, encounter.round);
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round,
      turnIndex: place,
      turnBudget: { ...freshBudget({ ownerId: monk.id, round }), actionUsed: true, attacksMade: 2, attacksAllowed: 2 },
      legendary: { ...encounter.legendary, due: [] },
    });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    const goblins = encounterRows.listEnemies(encounter.id);
    // Neither goes down to two strikes, so both are always made.
    getDatabase().prepare("UPDATE encounter_enemies SET max_hp = 200, current_hp = 200 WHERE encounter_id = ?").run(encounter.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    if (board) {
      maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
      getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
      const put = (refId, x, y) => maps.moveToken(maps.getTokenByRef(board.id, refId).id, x, y, 0);
      put(monk.id, 6, 6);
      goblins.forEach((goblin, index) => put(goblin.id, 5 + index * 2, 6));
    }
    messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content: "The goblins close in from both sides. It is Isk's turn." });
    flurryTables[viewport] = { id: table.id, monk: monk.id, goblins: goblins.map((goblin) => ({ id: goblin.id, name: goblin.displayName })) };
  }
}

// Tides of Chaos (scenario tides-of-chaos-card): per viewport, a Wild Magic
// sorcerer's turn in a fight with the feature's one use still there.
const tidesOfChaos = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `Chaos Table (${viewport})`,
      description: "A wild sorcerer and a goblin.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the chaos table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const sorcerer = sheets.createSheet(
      table.id,
      world.owner.id,
      3,
      heroInput({ name: "Ivo Quill", class: "sorcerer", subclass: "Wild Magic", level: 3, maxHp: 20, abilities: { dex: 14, con: 14, cha: 17 } }),
    );
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the chaos table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const place = encounter.order.findIndex((entry) => entry.characterId === sorcerer.id);
    if (place < 0) {
      throw new Error("the chaos table's sorcerer has no place in the order");
    }
    encounterRows.saveEncounter({ ...encounter, orderReady: true, turnIndex: place, turnBudget: null, legendary: { ...encounter.legendary, due: [] } });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    tidesOfChaos[viewport] = { id: table.id, sorcerer: sorcerer.id };
  }
}

// The features that move another creature (scenario paid-move-card, issue
// 1773): per row and viewport, the holder's turn in a fight on a cleared
// board, one ally in the feature's reach and one out of it.
const paidMoveTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  const rows = {
    telekinetic: { hero: { name: "Sera Holt", class: "fighter", subclass: "Psi Warrior", level: 5 }, near: [6, 3] },
    hiddenPaths: { hero: { name: "Wren Alder", class: "druid", subclass: "Circle of Dreams", level: 10 }, near: [4, 3] },
    benign: { hero: { name: "Ilse Marrin", class: "wizard", subclass: "School of Conjuration", level: 6 }, near: [6, 3] },
    crescent: { hero: { name: "Nyx Callow", class: "sorcerer", subclass: "Lunar Sorcery", level: 18 }, near: [4, 3], phase: "Crescent Moon" },
    misty: { hero: { name: "Tam Rill", class: "ranger", subclass: "Fey Wanderer", level: 15 }, near: [4, 3] },
  };
  // A GM who plays a character of their own: the same card at a table the
  // lead runs, where the board took no square from the Hand.
  rows.gm = { ...rows.telekinetic, runs: true };
  for (const [row, { hero, near, phase, runs }] of Object.entries(rows)) {
    paidMoveTables[row] = {};
    const gmId = runs ? world.owner.id : player.id;
    for (const viewport of ["desktop", "phone"]) {
      const title = `Paid Move Table (${row}, ${viewport})`;
      const table = campaigns.createCampaign(gmId, {
        title,
        description: "A feature that moves a friend, and two friends.",
        theme: "high-fantasy",
        maxPlayers: 6,
        startingLevel: hero.level,
        difficulty: "normal",
        gameSettings: { ttsEnabled: false, dmMode: "human" },
      });
      const seated = campaigns.joinByInviteCode(runs ? player.id : world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
      if ("error" in seated) {
        throw new Error(`could not seat the lead at ${title}: ${seated.error}`);
      }
      campaigns.setCampaignStatus(table.id, "active");
      const holder = sheets.createSheet(table.id, world.owner.id, hero.level, heroInput({ ...hero, maxHp: 60, abilities: { str: 14, dex: 14, con: 14, int: 16, wis: 16, cha: 16 } }));
      const nearAlly = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Bram Near", class: "rogue", level: 3, maxHp: 24 }));
      const farAlly = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Odo Far", class: "rogue", level: 3, maxHp: 24 }));
      const asGm = { kind: "human", userId: gmId };
      if (phase) {
        const chosen = await invokeEngine(campaigns.getCampaignById(table.id), asGm, { name: "use_resource", args: { characterId: holder.id, resource: "Lunar Phase", variant: phase } });
        if (!chosen.ok) {
          throw new Error(`${title}: the phase was not chosen: ${chosen.error}`);
        }
      }
      const started = await invokeEngine(campaigns.getCampaignById(table.id), asGm, { name: "start_encounter", args: { enemies: [{ monster: "goblin", count: 1 }] } });
      if (!started.ok) {
        throw new Error(`the fight of ${title} did not start: ${started.error}`);
      }
      const encounter = encounterRows.getActiveEncounter(table.id);
      const place = encounter.order.findIndex((entry) => entry.characterId === holder.id);
      if (place < 0) {
        throw new Error(`${title}: the holder has no place in the order`);
      }
      const board = maps.getBattleMapForEncounter(encounter.id);
      maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
      getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
      const put = (refId, x, y) => maps.moveToken(maps.getTokenByRef(board.id, refId).id, x, y, 0);
      put(holder.id, 3, 3);
      put(nearAlly.id, ...near);
      put(farAlly.id, 12, 8);
      put(encounterRows.listEnemies(encounter.id)[0].id, 3, 8);
      encounterRows.saveEncounter({ ...encounter, orderReady: true, turnIndex: place, turnBudget: null, legendary: { ...encounter.legendary, due: [] } });
      campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
      paidMoveTables[row][viewport] = { id: table.id, holder: holder.id, near: nearAlly.id, far: farAlly.id };
    }
  }
}

// A tiefling fighter's Infernal Legacy (scenario species-spells, issue
// #833): per viewport, on her turn in a fight, a 5th-level fighter whose race casts
// thaumaturgy, hellish rebuke and darkness with no Spellcasting of its own.
const speciesSpells = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `Infernal Table (${viewport})`,
    description: "A tiefling fighter and the spells of her blood.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 5,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the lead at the infernal table: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const fighter = sheets.createSheet(
    table.id,
    world.owner.id,
    5,
    heroInput({
      name: "Ash Marrow",
      race: "tiefling",
      class: "fighter",
      level: 5,
      maxHp: 44,
      abilities: { str: 16, con: 14, cha: 14 },
      equipment: [{ name: "Component pouch", qty: 1 }],
    }),
  );
  // In a fight on her turn, where the Hand deals her cards.
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
    name: "start_encounter",
    args: { enemies: [{ monster: "goblin", count: 1 }] },
  });
  if (!started.ok) {
    throw new Error(`the infernal table's fight did not start: ${started.error}`);
  }
  const encounter = encounterRows.getActiveEncounter(table.id);
  const place = encounter.order.findIndex((entry) => entry.characterId === fighter.id);
  if (place < 0) {
    throw new Error("the infernal table's fighter has no place in the order");
  }
  encounterRows.saveEncounter({ ...encounter, orderReady: true, turnIndex: place, turnBudget: null, legendary: { ...encounter.legendary, due: [] } });
  campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
  speciesSpells[viewport] = { id: table.id, fighter: fighter.id };
}

// Issue 668: a Hand notice ("already used their bonus action this turn")
// stayed into the next round while the chip was lit again. A fight a
// person runs (the player's seat), with the lead's fighter up, one per
// viewport, so the scenario can raise a notice and move the turn on.
const NOTICE_TITLE = "Notice Table";
const noticeTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${NOTICE_TITLE} (${viewport})`,
      description: "One goblin in a lane.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the notice table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(
      table.id,
      world.owner.id,
      3,
      heroInput({ name: "Oren Vale", class: "fighter", level: 3, equipment: [{ name: "Longsword", qty: 1, equipped: true }] }),
    );
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the notice table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const place = encounter.order.findIndex((entry) => entry.characterId === hero.id);
    if (place < 0) {
      throw new Error("the notice table's fighter has no place in the order");
    }
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(1, encounter.round),
      turnIndex: place,
      turnBudget: null,
      legendary: { ...encounter.legendary, due: [] },
    });
    const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    noticeTables[viewport] = { id: table.id, hero: hero.id };
  }
}

// The folded hand outside a fight (scenario out-of-fight-hand, discussion
// 1762): a quiet table a person runs (the player's seat), no fight on, with
// the lead's cleric holding Guidance and Cure Wounds beside cantrips that
// stay out of the folded hand. One per viewport: each run posts its lines.
const ATTACH_TITLE = "Quiet Study";
const attachTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `${ATTACH_TITLE} (${viewport})`,
    description: "A study, a desk, and nobody to fight.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the lead at the quiet study: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(
    table.id,
    world.owner.id,
    3,
    heroInput({
      name: "Sister Wren",
      class: "cleric",
      level: 3,
      equipment: [{ name: "Mace", qty: 1, equipped: true }],
      spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, cantrips: ["Guidance", "Sacred Flame"], prepared: ["Cure Wounds", "Guiding Bolt"], known: [] },
    }),
  );
  attachTables[viewport] = { id: table.id, hero: hero.id };
}

// Suggest (scenario suggest, issue 1410): a fight at a table a person runs
// (the player's seat) with the lead's fighter up and a goblin beside them,
// and a quiet table the AI narrates with the lead's rogue in a tavern, one
// of each per viewport.
const SUGGEST_FIGHT_TITLE = "Suggest Fight";
const SUGGEST_SCENE_TITLE = "Suggest Tavern";
const suggestTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${SUGGEST_FIGHT_TITLE} (${viewport})`,
      description: "Two goblins in a lane.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the suggest table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(
      table.id,
      world.owner.id,
      3,
      heroInput({ name: "Mara Quill", class: "fighter", level: 3, equipment: [{ name: "Longsword", qty: 1, equipped: true }, { name: "Shortbow", qty: 1 }, { name: "Arrows", qty: 20 }] }),
    );
    // Hurt, so Second Wind is a move worth suggesting beside the sword.
    sheets.patchSheet(hero.id, { currentHp: Math.max(1, Math.floor(hero.maxHp / 2)) });
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 2 }] },
    });
    if (!started.ok) {
      throw new Error(`the suggest table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    // The fighter with one goblin beside them and one across the lane, so a
    // sword reaches the first and only the bow the second.
    const [near, far] = encounterRows.listEnemies(encounter.id);
    const put = (refId, x, y) => maps.moveToken(maps.getTokenByRef(board.id, refId).id, x, y, 0);
    put(hero.id, 3, 3);
    put(near.id, 3, 4);
    put(far.id, Math.min(board.width - 1, 10), 3);
    const place = encounter.order.findIndex((entry) => entry.characterId === hero.id);
    if (place < 0) {
      throw new Error("the suggest table's fighter has no place in the order");
    }
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(1, encounter.round),
      turnIndex: place,
      turnBudget: null,
      legendary: { ...encounter.legendary, due: [] },
    });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });

    const tavern = campaigns.createCampaign(world.owner.id, {
      title: `${SUGGEST_SCENE_TITLE} (${viewport})`,
      description: "A quiet evening, and nothing asked of anyone yet.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(tavern.id, "active");
    sheets.createSheet(tavern.id, world.owner.id, 3, heroInput({ name: "Pell Harrow", class: "rogue", level: 3 }));
    messages.insertCampaignMessage({
      campaignId: tavern.id,
      seq: campaigns.allocateSeq(tavern.id),
      authorType: "dm",
      speech: [],
      content: "The Gilded Heron is nearly empty. Nenna wipes down the bar and will not look at the cot made up by the hearth, though nobody has slept in it for a month.",
    });
    suggestTables[viewport] = { id: table.id, hero: hero.id, near: near.id, far: far.id, scene: tavern.id };
  }
}

// Which weapon is out (scenario wield-chip, src/lib/dm/held-default.ts): a
// fighter saved without saying what they hold, as every sheet was, gets the
// default as they are made: the mail on, the longsword in hand, the handaxe
// and the bow packed. Their Hand marks each weapon card.
const WIELD_TITLE = "Wield Table";
const wieldTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${WIELD_TITLE} (${viewport})`,
      description: "One goblin in a lane.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the wield table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(
      table.id,
      world.owner.id,
      3,
      {
        ...heroInput({ name: "Tamsin Reed", class: "fighter", level: 3, equipment: [{ name: "Chain Mail", qty: 1 }, { name: "Longsword", qty: 1 }, { name: "Handaxe", qty: 1 }, { name: "Longbow", qty: 1 }] }),
        // A fighter's training, as the builder gives it, and the armor class
        // read from the mail.
        proficiencies: { saves: ["str", "con"], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] },
        acOverride: false,
      },
    );
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the wield table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const place = encounter.order.findIndex((entry) => entry.characterId === hero.id);
    if (place < 0) {
      throw new Error("the wield table's fighter has no place in the order");
    }
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(1, encounter.round),
      turnIndex: place,
      turnBudget: null,
      legendary: { ...encounter.legendary, due: [] },
    });
    const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    wieldTables[viewport] = { id: table.id, hero: hero.id };
  }
}

// The engine's guess never costs a turn (scenario guess-rehand,
// src/lib/dm/held-default.ts): an archer whose pack lists the shortsword
// before the longbow, made without saying what she holds, so the guess put
// the sword in her hand. It is her turn in a fight: the bow's card is open,
// and the sheet's weapon rows read In hand and Packed.
const GUESS_TITLE = "Guess Table";
const guessTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${GUESS_TITLE} (${viewport})`,
      description: "One goblin across a field.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the guess table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, world.owner.id, 3, {
      ...heroInput({ name: "Ayla Venn", class: "fighter", level: 3, equipment: [{ name: "Leather Armor", qty: 1 }, { name: "Shortsword", qty: 1 }, { name: "Longbow", qty: 1 }] }),
      proficiencies: { saves: ["str", "con"], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] },
      acOverride: false,
    });
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the guess table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const place = encounter.order.findIndex((entry) => entry.characterId === hero.id);
    if (place < 0) {
      throw new Error("the guess table's archer has no place in the order");
    }
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(1, encounter.round),
      turnIndex: place,
      turnBudget: null,
      legendary: { ...encounter.legendary, due: [] },
    });
    const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    guessTables[viewport] = { id: table.id, hero: hero.id };
  }
}

// Full hands ask which weapon goes back in the pack (scenario hands-full-ask,
// issue 1105): a two-weapon fighter on the road, in no fight, made without
// saying what he holds, so the engine's pick put the scimitar and the
// shortsword in his hands and left the dagger packed.
const HANDS_TITLE = "Hands Table";
const handsTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `${HANDS_TITLE} (${viewport})`,
    description: "A quiet road, and three blades for two hands.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the lead at the hands table: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(table.id, world.owner.id, 3, {
    ...heroInput({ name: "Jason Reed", class: "fighter", level: 3, equipment: [{ name: "Leather Armor", qty: 1 }, { name: "Scimitar", qty: 1 }, { name: "Shortsword", qty: 1 }, { name: "Dagger", qty: 1 }] }),
    proficiencies: { saves: ["str", "con"], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] },
    acOverride: false,
  });
  handsTables[viewport] = { id: table.id, hero: hero.id };
}

// PR 782: the after-the-roll card on a real parked roll. A table the player
// runs, with the lead's hero holding the Lucky feat, one per viewport: the
// scenario asks for a check from the GM's seat and the lead answers the card.
const AFTER_ROLL_TITLE = "Lucky Table";
// Lets every initiative still waiting on its roller's after-the-roll card
// stand, as the player pressing Keep does, so a seeded fight has its order.
async function keepOpeningRolls(campaignId) {
  const { listOpenPendingRolls } = await import("../../src/lib/db/dm-turns.ts");
  const { landPendingRoll } = await import("../../src/lib/dm/pending-roll-land.ts");
  for (let pass = 0; pass < 8; pass += 1) {
    const waiting = listOpenPendingRolls(campaignId).filter((roll) => roll.kind === "initiative" && roll.parkedFor === "after_roll" && roll.thrown);
    if (!waiting.length) {
      return;
    }
    for (const roll of waiting) {
      landPendingRoll(campaigns.getCampaignById(campaignId), roll, roll.thrown.outcome, roll.thrown.landing);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const afterRollTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `${AFTER_ROLL_TITLE} (${viewport})`,
    description: "A gate that will not lift.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the lead at the lucky table: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Tamsin Reed", class: "fighter", level: 3, feats: ["Lucky"] }));
  afterRollTables[viewport] = { id: table.id, hero: hero.id };
}

// PR 848: the after-the-roll card on an attack. A fight the player runs, with
// the lead's fighter beside a goblin, holding the Lucky feat and a Bardic
// Inspiration die. The lead rolls real dice, so the scenario enters a 10: with
// the seeded hero's +0, a miss against the goblin's AC 15 that both could
// save, every run. (A test table's dice script could force the server's
// throw, but the app's list of tables leaves test tables out.)
const AFTER_ATTACK_TITLE = "Lucky Swing";
const afterAttackTables = {};
const WRATH_TITLE = "Storm Swing";
const wrathTables = {};
// The same lane for the features chosen on that card: Guided Strike, Master
// Duelist and Favored by the Gods (scenario after-roll-riders).
const AFTER_RIDER_TITLE = "Favored Swing";
const afterRiderTables = {};
// A second player's swing, with the lead's cleric beside them holding War God's
// Blessing (scenario ally-reaction-on-roll).
const ALLY_TITLE = "Blessed Swing";
const allyTables = {};
// The same, with an artificer beside them (scenario flash-of-genius-on-roll).
const FLASH_TITLE = "Flash of Insight";
const flashTables = {};
const TOUCH_TITLE = "Deathly Swing";
const touchTables = {};
// A fighter whose real d20 is never entered: the lead skips the turn and the
// card leaves the screen with it (scenario after-roll-attack).
const SKIPPED_TITLE = "Skipped Swing";
const skippedTables = {};
// A player's hit with the lead's Graviturgy wizard beside them (Violent
// Attraction): scenario after-roll-helpers. Restore Balance is used before
// the roll (issue #908), so it has no lane on the after-the-roll card.
const ATTRACTION_TITLE = "Heavy Swing";
const attractionTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  for (const [title, tables, feats, patch] of [
    [AFTER_ATTACK_TITLE, afterAttackTables, ["Lucky"], { conditions: ["bardic inspiration (d8)"] }],
    [WRATH_TITLE, wrathTables, [], {
      class: "cleric",
      features: [{ name: "Channel Divinity: Destructive Wrath", source: "choice" }],
      resources: { channel_divinity: { max: 1, used: 0 } },
      spellcasting: { ability: "wis", known: [], prepared: [], cantrips: ["Shocking Grasp"], slots: {} },
    }],
    [AFTER_RIDER_TITLE, afterRiderTables, [], {
      features: [{ name: "Channel Divinity: Guided Strike", source: "choice" }, { name: "Master Duelist", source: "choice" }, { name: "Favored by the Gods", source: "choice" }],
      resources: { channel_divinity: { max: 2, used: 0 }, sub_master_duelist: { max: 1, used: 0 }, sub_favored_by_the_gods: { max: 1, used: 0 } },
    }],
    [ALLY_TITLE, allyTables, [], {
      class: "cleric",
      otherRolls: true,
      features: [{ name: "Channel Divinity: War God's Blessing", source: "choice" }],
      resources: { channel_divinity: { max: 2, used: 0 } },
    }],
    [FLASH_TITLE, flashTables, [], {
      class: "artificer",
      otherRolls: true,
      abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
      features: [{ name: "Flash of Genius", source: "choice" }],
      resources: { art_flash_of_genius: { max: 3, used: 0 } },
    }],
    [SKIPPED_TITLE, skippedTables, [], {}],
    [TOUCH_TITLE, touchTables, [], {
      class: "cleric",
      features: [{ name: "Channel Divinity: Touch of Death", source: "choice" }],
      resources: { channel_divinity: { max: 1, used: 0 } },
    }],
    [ATTRACTION_TITLE, attractionTables, [], {
      class: "wizard",
      otherRolls: true,
      features: [{ name: "Violent Attraction", source: "choice" }],
      resources: { sub_violent_attraction: { max: 3, used: 0 } },
    }],
  ]) for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${title} (${viewport})`,
      description: "One goblin in a lane.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", dicePolicy: "real_allowed" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the lucky swing table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(
      table.id,
      world.owner.id,
      3,
      heroInput({ name: "Tamsin Reed", class: patch.class ?? "fighter", level: 3, feats, equipment: [{ name: "Longsword", qty: 1, equipped: true }] }),
    );
    const { class: _heroClass, otherRolls, rollerPatch, ...heroPatch } = patch;
    sheets.patchSheet(hero.id, heroPatch);
    const roller = otherRolls
      ? sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Bren Ash", class: "fighter", level: 3, feats: [], equipment: [{ name: "Longsword", qty: 1, equipped: true }] }))
      : hero;
    if (rollerPatch) {
      sheets.patchSheet(roller.id, rollerPatch);
    }
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the lucky swing table's fight did not start: ${started.error}`);
    }
    // A hero who holds Lucky has an after-the-roll card on their initiative,
    // and the fight's order waits on it: their player lets it stand here.
    await keepOpeningRolls(table.id);
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [goblin] = encounterRows.listEnemies(encounter.id);
    for (const [token, x] of maps.listTokens(board.id).map((entry) => [entry, entry.refId === goblin.id ? 3 : 2])) {
      maps.moveToken(token.id, x, otherRolls && token.refId === hero.id ? 3 : 6, 0);
    }
    const place = encounter.order.findIndex((entry) => entry.characterId === roller.id);
    if (place < 0) {
      throw new Error("the lucky swing table's fighter has no place in the order");
    }
    encounterRows.saveEncounter({ ...encounterRows.getActiveEncounter(table.id), orderReady: true, round: Math.max(1, encounter.round), turnIndex: place, turnBudget: null, legendary: { ...encounter.legendary, due: [] } });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    // Set once the order is: real dice would have parked the initiative too.
    campaigns.setMemberRealDice(table.id, otherRolls ? player.id : world.owner.id, true);
    tables[viewport] = { id: table.id, hero: hero.id, roller: roller.id, goblin: goblin.id };
  }
}

// A workshop feat with actions and a bonus asked at the roll, held by the
// lead's fighter in a fight with one goblin (scenario workshop-feature-actions):
// its actions are Hand cards (src/lib/battlemap/hand-actions.ts).
const FEATURE_ACTION_TITLE = "Ember Lane";
const featureActionTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  const { createHomebrew } = await import("../../src/lib/db/homebrew.ts");
  const { normalizeHomebrewData } = await import("../../src/lib/homebrew/gear.ts");
  const featData = normalizeHomebrewData("feat", {
    desc: "Fire answers you.",
    prerequisite: "",
    uses: { count: 2, recharge: "short", action: "bonus", effect: { kind: "none" } },
    effects: [{ kind: "situational", applies: "attack", amount: "2", when: "you moved 20 feet straight toward the target" }],
    actions: [
      {
        name: "Searing Lash",
        activation: "bonus",
        cost: { kind: "use" },
        range: { kind: "feet", feet: 30 },
        target: { kind: "creature", count: 1 },
        steps: [
          { kind: "save", ability: "dex", dc: { from: "cha" }, onSuccess: "half" },
          { kind: "damage", dice: "2d6", type: "fire" },
          { kind: "condition", condition: "prone", rounds: 1 },
        ],
      },
    ],
  }, "Ember Adept");
  if (!("data" in featData)) throw new Error(`the ember feat did not normalize: ${featData.error}`);
  createHomebrew(player.id, { kind: "feat", name: "Ember Adept", data: featData.data });
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${FEATURE_ACTION_TITLE} (${viewport})`,
      description: "One goblin in a lane of embers.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) throw new Error(`could not seat the lead at the ember lane: ${seated.error}`);
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Tamsin Reed", class: "fighter", level: 3, feats: ["Ember Adept"], abilities: { str: 14, dex: 12, con: 12, int: 10, wis: 10, cha: 16 }, equipment: [{ name: "Longsword", qty: 1, equipped: true }] }));
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, { name: "start_encounter", args: { enemies: [{ monster: "goblin", count: 1 }] } });
    if (!started.ok) throw new Error(`the ember lane's fight did not start: ${started.error}`);
    await keepOpeningRolls(table.id);
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [goblin] = encounterRows.listEnemies(encounter.id);
    for (const token of maps.listTokens(board.id)) {
      maps.moveToken(token.id, 2, token.refId === goblin.id ? 4 : 2, 0);
    }
    const place = encounter.order.findIndex((entry) => entry.characterId === hero.id);
    if (place < 0) throw new Error("the ember lane's fighter has no place in the order");
    encounterRows.saveEncounter({ ...encounterRows.getActiveEncounter(table.id), orderReady: true, round: Math.max(1, encounter.round), turnIndex: place, turnBudget: null, legendary: { ...encounter.legendary, due: [] } });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    featureActionTables[viewport] = { id: table.id, hero: hero.id, goblin: goblin.id };
  }
}

// Items that grow and enhancements (scenario evolving-items): a table the
// lead runs as its GM, the player's hero carrying a growing blade two souls
// short of its first stage and a longsword with a rune laid on it. The
// lead's workshop holds the blade, the rune and a body enhancement.
const EVOLVING_TITLE = "Cinder Barrow";
const evolvingTables = {};
{
  const { createHomebrew } = await import("../../src/lib/db/homebrew.ts");
  const { normalizeHomebrewData } = await import("../../src/lib/homebrew/gear.ts");
  const make = (kind, name, raw) => {
    const made = normalizeHomebrewData(kind, raw, name);
    if (!("data" in made)) throw new Error(`${name} did not normalize: ${made.error}`);
    return createHomebrew(world.owner.id, { kind, name, data: made.data });
  };
  make("item", "Ashen Brand", {
    desc: "A blade that drinks the last breath of what it fells.",
    itemKind: "magic_item",
    rarity: "uncommon",
    requiresAttunement: true,
    weapon: { category: "martial", kind: "melee", damage: "1d8 slashing", base: "Longsword" },
    effects: [],
    growth: {
      counter: "souls",
      feeds: [{ on: "slay", amount: 1 }],
      stages: [
        { at: 3, name: "Ashen Brand, Kindled", desc: "Embers wake along its edge.", effects: [{ kind: "resistance", types: ["fire"] }], weaponRiders: { extra: [{ dice: "1d4", type: "fire" }] } },
        { at: 8, name: "Cinderheart", rarity: "rare", looks: "magic-staff", weaponRiders: { bonus: 1 } },
      ],
    },
    recipe: { gp: 250, days: 10, tool: "smith's tools", minLevel: 3 },
  });
  const sigil = make("enhancement", "Frost Sigil", { desc: "A rune of rime.", noun: "rune", appliesTo: ["melee"], craft: { gp: 50, days: 2, tool: "smith's tools" }, effects: [{ kind: "resistance", types: ["cold"] }], weaponRiders: { extra: [{ dice: "1d4", type: "cold" }] } });
  make("enhancement", "Tidemark", { desc: "Waves inked down the spine.", noun: "tattoo", appliesTo: ["body"], effects: [{ kind: "speed", mode: "swim", feet: 30 }] });
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${EVOLVING_TITLE} (${viewport})`,
      description: "A barrow of banked coals.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) throw new Error(`could not seat the player at the barrow: ${seated.error}`);
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, player.id, 3, heroInput({
      name: "Brannoc Vale",
      class: "fighter",
      level: 3,
      abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
      equipment: [
        { name: "Ashen Brand", qty: 1, equipped: true, attuned: true, growth: { count: 2, stage: 0 } },
        { name: "Longsword", qty: 1, enhancements: [{ id: sigil.id, name: "Frost Sigil" }] },
      ],
    }));
    evolvingTables[viewport] = { id: table.id, hero: hero.id };
  }
}

// Portent's numbers on a real parked roll: a table the player runs, with the
// lead's hero a School of Divination wizard holding two numbers.
const PORTENT_TITLE = "Seer's Table";
const portentTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `${PORTENT_TITLE} (${viewport})`,
    description: "Runes that will not read.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 5,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the lead at the seer's table: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Ione Vale", class: "wizard", subclass: "School of Divination", level: 5 }));
  sheets.patchSheet(hero.id, { resources: { ...hero.resources, sub_portent: { max: 2, used: 0 } }, foretold: [17, 3] });
  portentTables[viewport] = { id: table.id, hero: hero.id };
}

// Who rolls a player's dice (src/lib/dice/held-rolls.ts): a table the player
// runs, the lead's fighter on the server's dice until the scenario chooses
// otherwise in the dice picker.
const DIGITAL_DICE_TITLE = "Dice in Hand";
const digitalDiceTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `${DIGITAL_DICE_TITLE} (${viewport})`,
    description: "A gate that will not lift.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human", dicePolicy: "real_allowed" },
  });
  const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the lead at the dice table: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Brakka Stone", class: "fighter", level: 3 }));
  digitalDiceTables[viewport] = { id: table.id, hero: hero.id };
}

// Watching a fight for Portent (src/lib/dm/foresight.ts): a table the AI GM
// runs with the player steering, in a fight with one goblin, where the lead's
// Divination wizard holds two numbers. The stops come in the AI's turns, so
// the button stands only at a table like this one.
const WATCH_TITLE = "Seer's Watch";
const watchTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${WATCH_TITLE} (${viewport})`,
      description: "A goblin, and a wizard who has seen this before.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "steered" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the seer's watch: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Ione Vale", class: "wizard", subclass: "School of Divination", level: 5 }));
    sheets.patchSheet(hero.id, { resources: { ...hero.resources, sub_portent: { max: 2, used: 0 } }, foretold: [17, 3] });
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the seer's watch fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    encounterRows.saveEncounter({ ...encounter, orderReady: true, round: Math.max(1, encounter.round), legendary: { ...encounter.legendary, due: [] } });
    watchTables[viewport] = { id: table.id, hero: hero.id };
  }
}

// Out of a fight, the lead's Circle of Stars druid holds Weal (the ruling on
// issue #908): the Watch toggle stands for her at a table the AI GM plays,
// and her own check waits before the throw for the omen's d6 (scenario
// before-roll).
const STAR_TITLE = "Star Watch";
const starTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `${STAR_TITLE} (${viewport})`,
    description: "A druid who reads the stars.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 6,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "steered" },
  });
  const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the lead at the star watch: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(table.id, world.owner.id, 6, heroInput({ name: "Vela Stars", class: "druid", subclass: "Circle of Stars", level: 6 }));
  sheets.patchSheet(hero.id, { resources: { ...hero.resources, sub_cosmic_omen: { max: 3, used: 0 } }, omen: "weal" });
  starTables[viewport] = { id: table.id, hero: hero.id };
}

// A pointer move held for a watch stop (src/lib/dm/turn-hold.ts): the lead's
// fighter is up and frightened by a hold she saves against as her turn ends,
// and the player's Divination wizard watches the fight. The lead's End Turn
// waits on the wizard's stop; the scenario answers it as the player.
const HELD_TURN_TITLE = "Held Breath";
const heldTurnTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${HELD_TURN_TITLE} (${viewport})`,
      description: "A goblin, a frightened fighter, and a wizard who has seen this before.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "steered" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the held turn: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Wren Hale", class: "fighter", level: 5 }));
    const seer = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Ione Vale", class: "wizard", subclass: "School of Divination", level: 5 }));
    sheets.patchSheet(seer.id, { resources: { ...seer.resources, sub_portent: { max: 2, used: 0 } }, foretold: [17, 3] });
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the held turn's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const entry = (id) => encounter.order.find((each) => (each.kind === "pc" ? each.characterId : each.enemyId) === id);
    const goblin = encounter.order.find((each) => each.kind === "enemy");
    encounterRows.saveEncounter({ ...encounter, order: [entry(hero.id), entry(seer.id), goblin], turnIndex: 0, orderReady: true, round: Math.max(1, encounter.round), legendary: { ...encounter.legendary, due: [] } });
    sheets.patchSheet(hero.id, { conditions: ["frightened"], conditionMeta: { frightened: { spell: "Fear", source: "a shadow", saveEnds: { ability: "wis", dc: 30 } } } });
    sheets.setSheetWatching(seer.id, encounter.id);
    heldTurnTables[viewport] = { id: table.id, hero: hero.id, seer: seer.id };
  }
}

// Chronal Shift on another creature's roll (src/lib/dm/chronal-shift.ts). The
// lead's Chronurgy wizard beside the player's own fighter at a table the
// player runs: a check of the fighter's that fails waits on the wizard's
// screen too. And a fight the AI GM runs with the player steering, where the
// same wizard has the watch button for Chronal Shift.
const SHIFT_TITLE = "Turning Hour";
const CHRONAL_WATCH_TITLE = "Clockwork Watch";
const shiftTables = {};
const chronalWatchTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${SHIFT_TITLE} (${viewport})`,
      description: "A gate, a fighter, and a wizard who can turn the moment back.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the turning hour: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const wizard = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Ilse Marrow", class: "wizard", subclass: "Chronurgy Magic", level: 5 }));
    const ally = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Bran Ostler", class: "fighter", level: 5 }));
    shiftTables[viewport] = { id: table.id, wizard: wizard.id, ally: ally.id };

    const fight = campaigns.createCampaign(player.id, {
      title: `${CHRONAL_WATCH_TITLE} (${viewport})`,
      description: "A goblin, and a wizard who can turn the moment back.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "steered" },
    });
    const joined = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(fight.id).inviteCode);
    if ("error" in joined) {
      throw new Error(`could not seat the lead at the clockwork watch: ${joined.error}`);
    }
    campaigns.setCampaignStatus(fight.id, "active");
    const watcher = sheets.createSheet(fight.id, world.owner.id, 5, heroInput({ name: "Ilse Marrow", class: "wizard", subclass: "Chronurgy Magic", level: 5 }));
    const started = await invokeEngine(campaigns.getCampaignById(fight.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the clockwork watch fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(fight.id);
    encounterRows.saveEncounter({ ...encounter, orderReady: true, round: Math.max(1, encounter.round), legendary: { ...encounter.legendary, due: [] } });
    chronalWatchTables[viewport] = { id: fight.id, hero: watcher.id };
  }
}

// One account holding both the roller and the wizard who may answer the roll
// (play-test 2026-11-09, W-08): the lead plays a fighter and a Chronurgy
// wizard at a table the player runs, so a check of the fighter's that fails
// waits on the lead's own screen twice over, as the roller and as the helper.
const TWO_HANDS_TITLE = "Two Hands";
const twoHandsTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `${TWO_HANDS_TITLE} (${viewport})`,
    description: "A gate, and one player at two seats.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 5,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the lead at two hands: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const roller = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Wren Ashby", class: "fighter", level: 5 }));
  const wizard = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Ilse Marrow", class: "wizard", subclass: "Chronurgy Magic", level: 5 }));
  twoHandsTables[viewport] = { id: table.id, roller: roller.id, wizard: wizard.id };
}

// The ask before a character's opportunity attack (src/lib/dm/opportunity-ask.ts):
// a table the player runs, in a fight, one goblin beside the lead's fighter
// on an open board. The GM walks it away and the lead is asked Strike or
// Let it go (scripts/browser/scenarios/138-opportunity-ask.mjs).
const OPPORTUNITY_TITLE = "Breakaway Table";
const opportunityTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${OPPORTUNITY_TITLE} (${viewport})`,
      description: "A goblin that would rather not stay.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the breakaway table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, world.owner.id, 5, heroInput({
      name: "Wren Ashby", class: "fighter", level: 5, abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
      proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] },
      equipment: [{ name: "Longsword", qty: 1, equipped: true }],
    }));
    // The goblin's initiative, then the fighter's.
    clearDice();
    dice(1, 18);
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    clearDice();
    if (!started.ok) {
      throw new Error(`the breakaway table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [goblin] = encounterRows.listEnemies(encounter.id);
    // Hardy enough that a Strike never ends the fight under the scenario.
    getDatabase().prepare("UPDATE encounter_enemies SET max_hp = 200, current_hp = 200 WHERE id = ?").run(goblin.id);
    for (const token of maps.listTokens(board.id)) {
      maps.moveToken(token.id, token.refId === hero.id ? 2 : 3, 6, 0);
    }
    opportunityTables[viewport] = { id: table.id, hero: hero.id, goblin: goblin.id, goblinName: goblin.displayName };
  }
}

// A rogue's Steady Aim card (src/lib/dm/steady-aim.ts): a table the player
// runs, in a fight on the lead's turn, a goblin down an open board from the
// lead's rogue (scripts/browser/scenarios/205-steady-aim-card.mjs).
const STEADY_AIM_TITLE = "Steady Table";
const steadyAimTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${STEADY_AIM_TITLE} (${viewport})`,
      description: "A long, quiet hall, and one shot at it.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the steady table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, world.owner.id, 3, heroInput({
      name: "Vex Harrow", class: "rogue", level: 3, abilities: { str: 10, dex: 16, con: 12, int: 10, wis: 12, cha: 10 },
      proficiencies: { saves: ["dex", "int"], skills: ["stealth"], expertise: [], languages: ["Common"], tools: [], armor: ["light"], weapons: ["simple", "martial"] },
      equipment: [{ name: "Shortbow", qty: 1, equipped: true }, { name: "Arrow", qty: 20 }],
    }));
    // The goblin's initiative, then the rogue's.
    clearDice();
    dice(1, 18);
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    clearDice();
    if (!started.ok) {
      throw new Error(`the steady table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(1, encounter.round),
      turnIndex: Math.max(0, encounter.order.findIndex((slot) => slot.characterId === hero.id)),
      turnBudget: null,
      legendary: { ...encounter.legendary, due: [] },
    });
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    for (const token of maps.listTokens(board.id)) {
      maps.moveToken(token.id, token.refId === hero.id ? 2 : 7, 6, 0);
    }
    steadyAimTables[viewport] = { id: table.id, hero: hero.id };
  }
}

// Two names on a mounted pair's token (issue 1055, ruling 5): tables the
// player runs, a goblin on a wolf beside the lead's fighter on an open board.
// On `ride` it is the wolf's turn: the GM walks the pair away and the lead's
// card offers the goblin or the wolf. On `aim` it is the fighter's turn: she
// taps the pair's token to attack and is asked which of the two
// (scripts/browser/scenarios/147-rider-two-names.mjs). On `cast` the lead's
// hero is a wizard whose War Caster casts Fire Bolt as her opportunity attack,
// and the card offers the spell at either of the two. `dial` is a table the
// lead runs herself: her own dial on the pair's token asks the same two names
// (scripts/browser/scenarios/148-mounted-pair-small-gaps.mjs).
const RIDEBY_TITLE = "Rideby Table";
const ridebyTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    ridebyTables[viewport] = {};
    for (const part of ["ride", "aim", "cast", "dial"]) {
      const runs = part === "dial" ? world.owner : player;
      const table = campaigns.createCampaign(runs.id, {
        title: `${RIDEBY_TITLE} (${viewport}, ${part})`,
        description: "A goblin on a wolf, close enough to touch.",
        theme: "high-fantasy",
        maxPlayers: 6,
        startingLevel: 5,
        difficulty: "normal",
        gameSettings: { ttsEnabled: false, dmMode: "human" },
      });
      const seated = part === "dial" ? {} : campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
      if ("error" in seated) {
        throw new Error(`could not seat the lead at the rideby table: ${seated.error}`);
      }
      campaigns.setCampaignStatus(table.id, "active");
      const hero = sheets.createSheet(table.id, world.owner.id, 5, heroInput(part === "cast" ? {
        name: "Wren Ashby", class: "wizard", level: 5, abilities: { str: 10, dex: 12, con: 14, int: 16, wis: 10, cha: 10 },
        feats: ["War Caster"],
        spellcasting: { ability: "int", slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } }, prepared: ["Magic Missile"], known: [], cantrips: ["Fire Bolt"], spellbook: ["Magic Missile"] },
        equipment: [{ name: "Quarterstaff", qty: 1, equipped: true }],
      } : {
        name: "Wren Ashby", class: "fighter", level: 5, abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
        proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] },
        equipment: [{ name: "Longsword", qty: 1, equipped: true }],
      }));
      if (part === "cast") {
        // As use_resource "War Caster" with variant "Fire Bolt" leaves it.
        sheets.patchSheet(hero.id, { conditions: ["opportunity spell (Fire Bolt)"] });
      }
      clearDice();
      dice(1, 1, 18);
      const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: runs.id }, {
        name: "start_encounter",
        args: { enemies: [{ monster: "goblin", mount: "wolf" }] },
      });
      clearDice();
      if (!started.ok) {
        throw new Error(`the rideby table's fight did not start: ${started.error}`);
      }
      const encounter = encounterRows.getActiveEncounter(table.id);
      const board = maps.getBattleMapForEncounter(encounter.id);
      maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
      getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
      const rows = encounterRows.listEnemies(encounter.id);
      const rider = rows.find((enemy) => enemy.ridesEnemyId);
      const mount = rows.find((enemy) => enemy.id === rider?.ridesEnemyId);
      if (!rider || !mount) {
        throw new Error("the rideby table has no goblin on a wolf");
      }
      // Hardy enough that a Strike never ends the fight under the scenario.
      getDatabase().prepare("UPDATE encounter_enemies SET max_hp = 200, current_hp = 200 WHERE encounter_id = ?").run(encounter.id);
      for (const token of maps.listTokens(board.id)) {
        maps.moveToken(token.id, token.refId === hero.id ? 2 : 3, 6, 0);
      }
      // Whose turn it is: the wolf's for the ride past, the fighter's to aim.
      const live = encounterRows.getActiveEncounter(table.id);
      const rides = part === "ride" || part === "cast";
      const turnIndex = live.order.findIndex((slot) => (rides ? slot.enemyId === mount.id : slot.characterId === hero.id));
      encounterRows.saveEncounter({ ...live, turnIndex, turnBudget: null, reactionsUsed: [], legendary: { ...live.legendary, due: rides ? [mount.id] : [], acted: null } });
      ridebyTables[viewport][part] = { id: table.id, hero: hero.id, rider: rider.id, riderName: rider.displayName, mount: mount.id, mountName: mount.displayName };
    }
  }
}

// The damage roll card on real dice (play-test 2026-11-07, B5): a table the
// player runs, at real_allowed, in a fight with one goblin beside the lead's
// fighter, whose Piercer and Savage Attacker change the damage dice. It is
// her turn; she turns real dice on once the order is rolled. She is a
// halfling, so her attack card asks for one d20 and says Lucky's reroll.
const DAMAGE_STEPS_TITLE = "Quarry Table";
const damageStepTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${DAMAGE_STEPS_TITLE} (${viewport})`,
      description: "Raiders at the old quarry.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", dicePolicy: "real_allowed" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the quarry table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, world.owner.id, 5, heroInput({
      name: "Kestra Holm", race: "halfling", class: "fighter", level: 5, maxHp: 44, abilities: { str: 12, dex: 16 },
      feats: ["Piercer", "Savage Attacker"], equipment: [{ name: "Rapier", qty: 1, equipped: true }],
      features: [{ name: "Lucky (reroll nat 1 on d20)", source: "race" }],
    }));
    // The goblin's die, then the hero's: the hero acts first.
    clearDice();
    dice(1, 20);
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    clearDice();
    if (!started.ok) {
      throw new Error(`the quarry table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [goblin] = encounterRows.listEnemies(encounter.id);
    for (const token of maps.listTokens(board.id)) {
      maps.moveToken(token.id, token.refId === hero.id ? 5 : 6, 5, 0);
    }
    const index = encounter.order.findIndex((entry) => entry.characterId === hero.id);
    encounterRows.saveEncounter({ ...encounter, orderReady: true, turnIndex: Math.max(0, index), turnBudget: null, surprisedIds: [], reactionsUsed: [] });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    campaigns.setMemberRealDice(table.id, world.owner.id, true);
    damageStepTables[viewport] = { id: table.id, hero: hero.id, goblin: goblin.id };
  }
}

// Healing dice on real dice (issue 902): a table the player runs, at
// real_allowed, where the lead's fighter is hurt and rolls physical dice. The
// GM's seat plays her Second Wind, and the d10 is hers to roll.
const HEALING_DICE_TITLE = "Infirmary Table";
const healingDiceTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(player.id, {
    title: `${HEALING_DICE_TITLE} (${viewport})`,
    description: "A long road and a short breath.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human", dicePolicy: "real_allowed" },
  });
  const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the lead at the infirmary table: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Maren Vost", class: "fighter", level: 3, maxHp: 28, abilities: { str: 16, con: 14 } }));
  sheets.patchSheet(hero.id, { currentHp: 6 });
  campaigns.setMemberRealDice(table.id, world.owner.id, true);
  healingDiceTables[viewport] = { id: table.id, hero: hero.id };
}

// Hit dice on real dice (issue 902): the same kind of table just after a
// short rest, with the lead's hurt fighter still choosing her hit dice and a
// bard in the party, so the first die she spends carries the song's d6.
const HIT_DICE_TITLE = "Rest Stop Table";
const hitDiceTables = {};
{
  const { openShortRestWindow } = await import("../../src/lib/db/clock.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `${HIT_DICE_TITLE} (${viewport})`,
      description: "An hour by the road, and a song.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", dicePolicy: "real_allowed" },
    });
    const seated = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the lead at the rest stop table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Maren Vost", class: "fighter", level: 3, maxHp: 28, abilities: { str: 16, con: 14 } }));
    sheets.patchSheet(hero.id, { currentHp: 6 });
    sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Lira Quill", class: "bard", level: 2, maxHp: 15, abilities: { cha: 16 } }));
    campaigns.setMemberRealDice(table.id, world.owner.id, true);
    openShortRestWindow(table.id, [hero.id]);
    hitDiceTables[viewport] = { id: table.id, hero: hero.id };
  }
}

// Issue 530: a running campaign the lead steers, one per viewport, to step
// out of play to its prep and back without ending anything.
const PREP_RETURN_TITLE = "Waystation Table";
const prepReturn = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `${PREP_RETURN_TITLE} (${viewport})`,
    description: "A campaign between sessions.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the player at ${PREP_RETURN_TITLE}: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Odile Fenwick", class: "fighter", level: 3 }));
  sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Ansel Fenwick", class: "rogue", level: 3 }));
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [],
    content: "The waystation's fire burns low. The road north waits for morning.",
  });
  prepReturn[viewport] = table.id;
}

// Issue 668: the "Previously" recap that opens a session took the faint
// italic of a system line. A table that has just been given one, under the
// passage it follows, one per viewport, so the scenario reads the card.
const RECAP_TITLE = "Recap Table";
const recapTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `${RECAP_TITLE} (${viewport})`,
    description: "A table back after a week away.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the player at ${RECAP_TITLE}: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Corra Venn", class: "fighter", level: 3 }));
  sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Ilse Marsh", class: "rogue", level: 3 }));
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [],
    content: "The mill wheel turns in the dark, and nobody answers at the miller's door.",
  });
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "system",
    glyph: "cue-bell",
    content: "Previously: You reached the mill at dusk, found the miller's daughter gone, and followed her lantern's tracks to the edge of the fen.",
  });
  recapTables[viewport] = table.id;
}

// Issue 917: a line a short tag splits ("...," she says. "...") was drawn
// as two cards for one speaker with the tag stranded between. A passage
// with both kinds of split and a reply from someone else, its lines stored
// as the claims reader stores them, one table per viewport.
const SPLIT_LINE_TITLE = "Split Line Table";
const splitLineTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `${SPLIT_LINE_TITLE} (${viewport})`,
    description: "A table at the crossroads.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Corra Venn", class: "fighter", level: 3 }));
  const marla = { kind: "npc", id: "npc-split-marla", name: "Marla" };
  const pike = { kind: "npc", id: "npc-split-pike", name: "Old Pike" };
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [
      { line: "We ride at dawn,", speaker: marla },
      { line: "and not a moment later.", speaker: marla },
      { line: "Aye,", speaker: pike },
      { line: "Two roads,", speaker: marla },
      { line: "Pick one.", speaker: marla },
    ],
    content:
      'Marla rolls the map flat on the crate. "We ride at dawn," said Marla, "and not a moment later." "Aye," says Old Pike, and spits into the fire.' +
      '\n\nShe taps the fork in the road. "Two roads," she says. "Pick one."',
  });
  splitLineTables[viewport] = table.id;
}

// Issue 539: a table outside a fight, narration on, with two passages to
// read aloud one after the other (scenario narration-replay).
const REPLAY_TITLE = "Replay Table";
const replayTable = campaigns.createCampaign(world.owner.id, {
  title: REPLAY_TITLE,
  description: "Two passages to hear, one after the other.",
  theme: "high-fantasy",
  maxPlayers: 4,
  startingLevel: 3,
  difficulty: "normal",
  gameSettings: { ttsEnabled: true },
});
campaigns.setCampaignStatus(replayTable.id, "active");
sheets.createSheet(replayTable.id, world.owner.id, 3, heroInput({ name: "Maren Holt", class: "bard", level: 3 }));
for (const content of [
  "Fog lifts off the millpond. A heron stands in the reeds and watches the road.",
  "Bells ring from the abbey on the hill. The gate below swings open for the carts.",
]) {
  messages.insertCampaignMessage({ campaignId: replayTable.id, seq: campaigns.allocateSeq(replayTable.id), authorType: "dm", speech: [], content });
}

// Audit 2026-10-26: a lobby with voice and transcription on, the player
// seated beside the lead, for the microphone checks (scenario voice-mic).
const VOICE_TITLE = "Voice Table";
const voiceTable = campaigns.createCampaign(world.owner.id, {
  title: VOICE_TITLE,
  description: "A table that talks before it plays.",
  theme: "high-fantasy",
  maxPlayers: 4,
  startingLevel: 1,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false, voice: { enabled: true, transcribe: true } },
});
campaigns.joinByInviteCode(player.id, voiceTable.inviteCode);

// Issue 1186: a lobby with voice on, the player seated with a ready hero and
// the lead without one yet, for the call held through the character builder
// and into play (scenario voice-builder). One per viewport, because the
// scenario starts the adventure.
const VOICE_BUILDER_TITLE = "Voice Builder Table";
const voiceBuilderTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `${VOICE_BUILDER_TITLE} (${viewport})`,
    description: "A table that talks while it builds.",
    theme: "high-fantasy",
    maxPlayers: 4,
    startingLevel: 1,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, voice: { enabled: true, transcribe: false } },
  });
  const seated = campaigns.joinByInviteCode(player.id, table.inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the player at the voice builder table: ${seated.error}`);
  }
  sheets.createSheet(table.id, player.id, 1, heroInput({ name: "Wren Hale", class: "rogue", level: 1 }));
  campaigns.setMemberReady(table.id, player.id, true);
  voiceBuilderTables[viewport] = table.id;
}

// Issue 1542 (scenario extra-feats), one set per viewport, because the
// scenario gives and takes: a lobby whose lead is asked about the feat the
// player's hero brings from their library, and a hero in the lead's own
// library to give one to.
const EXTRA_FEATS_TITLE = "Gift Table";
const extraFeatTables = {};
{
  const { changeExtraFeats } = await import("../../src/lib/srd/extra-feats.ts");
  const { extraFeatContextFor } = await import("../../src/lib/characters/extra-feats.ts");
  const { instantiateIntoCampaign } = await import("../../src/lib/db/characters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${EXTRA_FEATS_TITLE} (${viewport})`,
      description: "A table where the old king leaves everyone something.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const seated = campaigns.joinByInviteCode(player.id, table.inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the gift table: ${seated.error}`);
    }
    const plain = { ...brann.sheet, name: "Orla Venn", portrait: null };
    const given = changeExtraFeats(plain, 3, { give: [{ feat: "Tough" }] }, { by: player.username, campaignId: null }, extraFeatContextFor([player.id]));
    if (!given.ok) {
      throw new Error(`could not give Orla her feat: ${given.problems.join(" ")}`);
    }
    const orla = createCharacter(player.id, 3, given.sheet);
    const sheet = instantiateIntoCampaign(orla.id, table.id, player.id, 3);
    if ("error" in sheet) {
      throw new Error(`could not seat Orla at the gift table: ${sheet.error}`);
    }
    const mine = createCharacter(world.owner.id, 3, { ...brann.sheet, name: `Hask Emberlow (${viewport})`, portrait: null });
    extraFeatTables[viewport] = { id: table.id, hero: sheet.id, heroName: sheet.name, maxHp: sheet.maxHp, library: mine.id, libraryName: mine.name };
  }
}

// Audit 2026-10-26 K01: a quiet table whose music, takes and stings are
// heard one after another (scenario ambience-takes).
const SOUND_TITLE = "Sound Table";
const soundTable = campaigns.createCampaign(world.owner.id, {
  title: SOUND_TITLE,
  description: "Music that changes with the scene.",
  theme: "high-fantasy",
  maxPlayers: 4,
  startingLevel: 3,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
// A second listener, for the song the table shares (scenario table-song).
const joinedSound = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(soundTable.id).inviteCode);
if ("error" in joinedSound) {
  throw new Error(`could not seat the player at ${SOUND_TITLE}: ${joinedSound.error}`);
}
campaigns.setCampaignStatus(soundTable.id, "active");
sheets.createSheet(soundTable.id, world.owner.id, 3, heroInput({ name: "Ilsa Venn", class: "bard", level: 3 }));
sheets.createSheet(soundTable.id, player.id, 3, heroInput({ name: "Oren Pell", class: "fighter", level: 3 }));
messages.insertCampaignMessage({
  campaignId: soundTable.id,
  seq: campaigns.allocateSeq(soundTable.id),
  authorType: "dm",
  speech: [],
  content: "Rain taps on the shutters. Somewhere below, a fiddler starts a slow tune.",
});

// Backlog F9: two lobbies at level 5 for the multiclass build (scenario
// builder-multiclass), one that allows a second class and one that turns
// multiclassing off. The lead builds a hero at each; the scenario gives up
// the seat again.
const multiclassTable = campaigns.createCampaign(world.owner.id, {
  title: "Two Paths",
  description: "A level 5 table where a hero may split their levels.",
  theme: "high-fantasy",
  maxPlayers: 4,
  startingLevel: 5,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false },
});
const singleClassTable = campaigns.createCampaign(world.owner.id, {
  title: "One Path",
  description: "A level 5 table that turns multiclassing off.",
  theme: "high-fantasy",
  maxPlayers: 4,
  startingLevel: 5,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false, multiclassingEnabled: false },
});

// A table that meets weekly (the session-hold scenario, issue 586): the lead
// ends tonight's session from the header, every seat waits between sessions
// with the next date and its RSVP in a banner, and the lead starts the next
// one where play stopped. One per viewport so each run starts in play.
const weekly = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `The Weekly Road (${viewport})`,
    description: "A caravan road the party travels one evening a week.",
    theme: "high-fantasy",
    maxPlayers: 4,
    startingLevel: 2,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  const joinedWeekly = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in joinedWeekly) {
    throw new Error(`could not seat the player at the weekly table: ${joinedWeekly.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, world.owner.id, 2, heroInput({ name: "Wren Ashby", class: "ranger", level: 2 }));
  const rider = sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Tamsin Holt", class: "fighter", level: 2 }));
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [],
    content: "The caravan stops at the toll bridge as the sun goes down. The bridge-warden wants a word.",
  });
  weekly[viewport] = { id: table.id, title: `The Weekly Road (${viewport})`, rider: rider.id };
}

// A table whose first session ended (the coauthors-proposals scenario): its
// World tab's From play lists what the session proposes for the world. The
// seeded server has no text model, so the list is the names the session
// said that the world does not have yet, each with its line.
const { endSession: endSeededSession } = await import("../../src/lib/dm/session-hold.ts");
const fromPlay = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `The Drowned Bell (${viewport})`,
    description: "A harbour town where the party spent one evening.",
    theme: "high-fantasy",
    maxPlayers: 4,
    startingLevel: 2,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, world.owner.id, 2, heroInput({ name: "Wren Ashby", class: "ranger", level: 2 }));
  for (const content of [
    "Rain lashes the docks. A hooded woman named Sela Marrow waits by the bell tower.",
    "Sela Marrow says she serves the Order of the Gilded Gate, and that the harbour master owes her a debt.",
    "She presses a brass key into your hand: the Tidewarden's Key.",
  ]) {
    messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content });
  }
  endSeededSession(table.id, { id: world.owner.id, username: world.owner.username });
  fromPlay[viewport] = { id: table.id, title: `The Drowned Bell (${viewport})` };
}

// A table that talks in the voice room (the transcript-export scenario): two
// sessions of what was said aloud, the second in play, and secrets the GM
// keeps from the player's export. One per viewport so each run edits its own.
const transcriptTables = {};
{
  const voiceLines = await import("../../src/lib/db/voice-transcript.ts");
  const { publishPersisted } = await import("../../src/lib/events.ts");
  const factRows = await import("../../src/lib/db/facts.ts");
  const loreRows = await import("../../src/lib/db/lore.ts");
  const questRows = await import("../../src/lib/db/quests.ts");
  const npcRows = await import("../../src/lib/db/npcs.ts");
  const pinRows = await import("../../src/lib/db/pins.ts");
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `The Saltmere Bell (${viewport})`,
      description: "A harbour town whose bell tolls at midnight, though nobody rings it.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 2,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const joined = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in joined) throw new Error(`could not seat the player at the Saltmere table: ${joined.error}`);
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 2, heroInput({ name: "Wren Ashby", class: "ranger", level: 2 }));
    sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Mira Holt", class: "rogue", level: 2 }));
    const narrate = (content) =>
      messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content });
    const bell = narrate("The bell of Saltmere tolls at midnight, and the harbour falls silent.");
    voiceLines.insertTranscriptLines(table.id, player.id, [
      { speaker: "Mira Holt", text: "Who rings a bell at midnight?", startedAt: "2026-12-01T20:00:00.000Z", clockLabel: "" },
    ]);
    voiceLines.insertTranscriptLines(table.id, world.owner.id, [
      { speaker: "Wren Ashby", text: "Nobody honest. I climb the tower to look.", startedAt: "2026-12-01T20:00:20.000Z", clockLabel: "" },
    ]);
    await pause();
    publishPersisted(table.id, "session_ended", { at: Date.now(), userId: world.owner.id, name: "owner", number: 1 });
    await pause();
    publishPersisted(table.id, "session_started", { at: Date.now(), userId: world.owner.id, name: "owner", number: 2 });
    await pause();
    // A long night on the harbour: more lines than the table's snapshot of a
    // hundred, so a jump back to session 1's bell brings in older lines
    // first, and a memory pinned on an early hour is out of the snapshot too.
    const hours = [];
    for (let hour = 1; hour <= 110; hour += 1) {
      hours.push(narrate(`Hour ${hour} of the watch: the tide turns along the harbour wall.`));
    }
    const pinned = hours[2];
    pinRows.createPin({ campaignId: table.id, messageId: pinned.id, text: pinned.content, isFullMessage: true, pinnedByUserId: world.owner.id });
    const rope = narrate("In the tower you find the bell rope cut clean, and salt on the stair.");
    voiceLines.insertTranscriptLines(table.id, player.id, [
      { speaker: "Mira Holt", text: "The rope was cut with a silver blade.", startedAt: "2026-12-08T20:00:00.000Z", clockLabel: "" },
    ]);
    voiceLines.insertTranscriptLines(table.id, world.owner.id, [
      { speaker: "Speaker", text: "Then someone in this town owns a silver knife.", startedAt: "2026-12-08T20:00:30.000Z", clockLabel: "" },
      { speaker: "Speaker", text: "Let us ask the harbourmaster.", startedAt: "2026-12-08T20:01:00.000Z", clockLabel: "" },
    ]);
    factRows.insertFact({ campaignId: table.id, category: "world", subject: "The bell", fact: "It tolls at midnight.", source: "manual" });
    factRows.insertFact({ campaignId: table.id, category: "world", subject: "The harbourmaster", fact: "The harbourmaster rings the bell for the smugglers.", knownBy: "dm", source: "manual" });
    loreRows.insertLoreEntry({ campaignId: table.id, category: "history", title: "The Saltmere Bell", body: "Cast a century ago.\n:::secret\nCast from a drowned crown.\n:::", tags: [] });
    questRows.insertQuest({ campaignId: table.id, title: "Find who rings the bell", visibility: "party", objectives: [{ id: "o1", text: "Climb the tower", done: true }] });
    const tamsin = npcRows.upsertNpc({ campaignId: table.id, name: "Old Tamsin", role: "bell-keeper" });
    npcRows.markNpcMet(tamsin.id);
    transcriptTables[viewport] = { id: table.id, title: `The Saltmere Bell (${viewport})`, bellId: bell.id, ropeId: rope.id, pinnedId: pinned.id };
  }
}

// A table whose party has met people and places over two sessions (the
// codex scenario, notes wave C1): a fence named in the story and a monk the
// party dealt with, a factor nobody has heard of yet, an inn and its cellar
// reached, an archive only rumoured, a party fact and a GM secret, lore that
// [[links]] the fence, and a bond. The lead steers this AI-run table; the
// player reads the codex as a player. One per viewport, since the scenario
// renames the fence. Pictures are on, so the lead is offered Paint on an
// entry with no picture, and session 1 has a recap naming the fence, so the
// rename's preview lists it under Recaps.
const codexTables = {};
{
  const codexRecaps = await import("../../src/lib/db/session-recaps.ts");
  const npcs = await import("../../src/lib/db/npcs.ts");
  const bonds = await import("../../src/lib/db/relationships.ts");
  const places = await import("../../src/lib/db/locations.ts");
  const facts = await import("../../src/lib/db/facts.ts");
  const events = await import("../../src/lib/events.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `The Lantern Coast (${viewport})`,
      description: "Smugglers, a drowned library and the people who keep its secrets.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 2,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the codex table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 2, heroInput({ name: "Wren Ashby", class: "ranger", level: 2 }));
    const tamsin = sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Tamsin Holt", class: "fighter", level: 2 }));
    const say = (content, extra = {}) =>
      messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content, ...extra });
    const inn = places.upsertCurrentLocation({ campaignId: table.id, name: "The Gilded Goose" });
    places.insertKnownLocation({ campaignId: table.id, name: "The Sunken Archive" });
    const marla = npcs.upsertNpc({ campaignId: table.id, name: "Marla Venn", trait: "Fences cult coin.", gender: "Female" });
    const oswin = npcs.upsertNpc({ campaignId: table.id, name: "Brother Oswin", gender: "Male" });
    npcs.markNpcMet(oswin.id);
    npcs.upsertNpc({ campaignId: table.id, name: "The Hooded Factor" });
    say("Rain hammers the shutters of the Gilded Goose as you shoulder inside.", { locationId: inn.id });
    say("Marla Venn waves you over to a corner table and slides a sealed letter across.");
    events.publishPersisted(table.id, "session_ended", { at: Date.now(), userId: world.owner.id, name: "Lead", number: 1 });
    events.publishPersisted(table.id, "session_started", { at: Date.now(), userId: world.owner.id, name: "Lead", number: 2 });
    const cellar = places.upsertCurrentLocation({ campaignId: table.id, name: "Goose Cellar" });
    places.setLocationParent(table.id, cellar.id, "The Gilded Goose");
    say("Below the inn, Brother Oswin is counting crates by candlelight.", { locationId: cellar.id });
    say("Brother Oswin swears Marla Venn has never set foot in the cellar.");
    facts.insertFact({ campaignId: table.id, category: "npc", subject: "Marla Venn", fact: "Marla Venn owes the dockside guild a great deal of silver.", source: "manual" });
    facts.insertFact({ campaignId: table.id, category: "npc", subject: "Marla Venn", fact: "Marla Venn reports to the Hooded Factor.", knownBy: "dm", source: "manual" });
    getDatabase()
      .prepare(`INSERT INTO lore_entries (id, campaign_id, category, title, body, tags_json, pinned, visibility, created_at, updated_at) VALUES (?, ?, 'culture', ?, ?, '[]', 0, 'party', ?, ?)`)
      .run(crypto.randomUUID(), table.id, "The Lantern Coast", "Smugglers' coves line the coast. [[Marla Venn]] knows most of them.", new Date().toISOString(), new Date().toISOString());
    const bond = bonds.ensureRelationship({ campaignId: table.id, characterId: tamsin.id, characterName: tamsin.name, subjectKind: "npc", subjectName: "Marla Venn" });
    bonds.patchRelationship(bond.id, { approval: 30 });
    campaigns.updateStorySettings(table.id, { imageGenerationEnabled: true });
    codexRecaps.upsertRecapJob({ campaignId: table.id, number: 1, fromSeq: 1, toSeq: 2, startedAt: "", endedAt: new Date().toISOString(), boot: "seed" });
    codexRecaps.saveRecapText(table.id, 1, {
      party: {
        leftOff: "Marla Venn slid a sealed letter across the table at the Gilded Goose, and nobody has opened it yet.",
        inShort: ["You sheltered from the rain at the Gilded Goose.", "Marla Venn found you before you found her."],
        story: ["Rain drove you into the Gilded Goose, where Marla Venn was waiting with a letter."],
      },
      gm: { secrets: ["Marla Venn reports to the Hooded Factor."], arcs: [], quests: [] },
      source: "record",
      attendees: [],
    });
    codexTables[viewport] = { id: table.id, title: `The Lantern Coast (${viewport})`, marla: marla.id, inn: inn.id };
  }
}

// The party stash (issue 1593): the lead's hero carries a stack, a wand and
// coin, the shared pack and the common purse already hold something, and the
// other player's hero is down, so their window is only to be looked at. One
// per viewport, because the scenario moves things.
const stashTables = {};
{
  const { updateParty } = await import("../../src/lib/db/party.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `The Shared Wagon (${viewport})`,
      description: "A party that keeps its rope in one place.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the stash table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const wren = sheets.createSheet(table.id, world.owner.id, 3, heroInput({
      name: "Wren Ashby",
      class: "ranger",
      level: 3,
      gold: 12,
      equipment: [
        { name: "Torch", qty: 10, weight: 1, tags: [] },
        { name: "Wand of Magic Missiles", qty: 1, weight: 1, tags: [], charges: 3 },
        { name: "Rope, hempen (50 feet)", qty: 2, weight: 10, tags: [] },
        { name: "Tent, two-person", qty: 1, weight: 20, tags: [] },
      ],
    }));
    const tamsin = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Tamsin Holt", class: "fighter", level: 3, gold: 3, equipment: [{ name: "Longsword", qty: 1, weight: 3, tags: ["weapon"] }] }));
    sheets.patchSheet(tamsin.id, { currentHp: 0 });
    updateParty(table.id, (party) => ({ ...party, copper: 4200, inventory: [{ name: "Potion of Healing", qty: 3, weight: 0.5, tags: [] }, { name: "Crowbar", qty: 1, weight: 5, tags: [] }] }));
    messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content: "The wagon creaks to a halt at the edge of the pines." });
    stashTables[viewport] = { id: table.id, title: `The Shared Wagon (${viewport})`, wren: wren.id };
  }
}

// A campaign a person runs that plays at a kitchen table or on Discord and
// keeps its sessions here (the session-upload scenario): the owner holds the
// GM seat, one player has a hero, and nothing has been played in the page,
// so the chronicle offers the first session. One per viewport.
const elsewhere = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `The Kitchen Table (${viewport})`,
    description: "A campaign played around a kitchen table on Fridays.",
    theme: "high-fantasy",
    maxPlayers: 4,
    startingLevel: 1,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const joinedElsewhere = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in joinedElsewhere) {
    throw new Error(`could not seat the player at the kitchen table: ${joinedElsewhere.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, player.id, 1, heroInput({ name: "Mara Quill", class: "rogue", level: 1 }));
  elsewhere[viewport] = { id: table.id, title: `The Kitchen Table (${viewport})` };
}

// The same kind of table for the scenario that brings recordings in from
// outside the dialog (a link, the apps' share sheet, a drop), so it never
// meets the sessions the session-upload scenario adds.
const sharedIn = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `The Long Table (${viewport})`,
    description: "A campaign played on Discord, recorded by a bot.",
    theme: "high-fantasy",
    maxPlayers: 4,
    startingLevel: 1,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  const joinedShared = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in joinedShared) {
    throw new Error(`could not seat the player at the long table: ${joinedShared.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  sheets.createSheet(table.id, player.id, 1, heroInput({ name: "Iven Ash", class: "fighter", level: 1 }));
  sharedIn[viewport] = { id: table.id, title: `The Long Table (${viewport})` };
}

// Session recaps (src/lib/dm/session-recap.ts): a weekly table whose first
// session has ended and whose recap is written, unread by the player: the
// Last session card in the between-sessions banner, Story > Sessions, the
// reader with the player's own part, and "Recap ready" on the home. The
// rows are written as the job writes them, so the run never waits on a
// model. One per viewport so each run starts unread.
const recapReady = {};
{
  const { publishPersisted } = await import("../../src/lib/events.ts");
  const recapStore = await import("../../src/lib/db/session-recaps.ts");
  const { insertFact } = await import("../../src/lib/db/facts.ts");
  const npcStore = await import("../../src/lib/db/npcs.ts");
  for (const viewport of ["desktop", "phone"]) {
    const title = `The Lantern Road (${viewport})`;
    const table = campaigns.createCampaign(world.owner.id, {
      title,
      description: "A table that meets on Thursdays.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 2,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const joined = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in joined) {
      throw new Error(`could not seat the player at ${title}: ${joined.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const lead = sheets.createSheet(table.id, world.owner.id, 2, heroInput({ name: "Wren Ashby", class: "ranger", level: 2 }));
    const hero = sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Tamsin Holt", class: "fighter", level: 2 }));
    const say = (authorType, content, extra = {}) =>
      messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType, speech: [], content, ...extra });
    say("dm", "The ferry lantern swings over the black water. Old Mara waits on the far bank.");
    say("player", "I hail the ferrywoman and ask her price.", { userId: player.id, characterId: hero.id });
    say("dm", "Old Mara names her price: a silver bell from the drowned chapel. The ferry stays moored until you bring it. What do you do?");
    npcStore.upsertNpc({ campaignId: table.id, name: "Old Mara", attitude: "indifferent", gender: "Female" });
    npcStore.markNpcMet(npcStore.getNpcByName(table.id, "Old Mara").id);
    insertFact({ campaignId: table.id, category: "npc", subject: "Old Mara", fact: "Old Mara keeps the only ferry across the Blackwater.", knownBy: "party", source: "manual" });
    insertFact({ campaignId: table.id, category: "npc", subject: "Old Mara", fact: "Old Mara drowned the chapel's priest.", knownBy: "dm", source: "manual" });
    const ended = Date.now() - 2 * 60 * 60 * 1000;
    publishPersisted(table.id, "session_ended", { at: ended, userId: world.owner.id, name: world.owner.username, number: 1 });
    say("system", "Session 1 ends.", { glyph: "cue-bell" });
    const endSeq = getDatabase().prepare(`SELECT MAX(seq) AS seq FROM campaign_events WHERE campaign_id = ? AND type = 'session_ended'`).get(table.id).seq;
    const startedAt = new Date(ended - (3 * 60 + 10) * 60 * 1000).toISOString();
    recapStore.upsertRecapJob({ campaignId: table.id, number: 1, fromSeq: 1, toSeq: endSeq, startedAt, endedAt: new Date(ended).toISOString(), boot: "seed" });
    const attendees = [
      { userId: world.owner.id, name: world.owner.username, characterId: lead.id, characterName: "Wren Ashby" },
      { userId: player.id, name: player.username, characterId: hero.id, characterName: "Tamsin Holt" },
    ];
    recapStore.saveRecapText(table.id, 1, {
      party: {
        leftOff: "The party stands on the ferry landing at dusk. Old Mara will not cast off until someone brings her the silver bell from the drowned chapel, and the chapel lies under the Blackwater.",
        inShort: ["The party reached the Blackwater ferry.", "Tamsin hailed Old Mara and asked her price.", "Old Mara asked for the silver bell from the drowned chapel."],
        story: [
          "The caravan road ended at the Blackwater, where a single lantern swung over the ferry. Old Mara waited on the far bank.",
          "Tamsin Holt hailed the ferrywoman and asked her price. Old Mara named it: the silver bell from the drowned chapel, and the ferry would stay moored until it was brought.",
        ],
      },
      gm: { secrets: ["Old Mara drowned the chapel's priest. (the party does not know this)"], arcs: [], quests: [] },
      source: "model",
      attendees,
    });
    recapStore.saveSeat({ campaignId: table.id, number: 1, userId: world.owner.id, characterId: lead.id, characterName: "Wren Ashby", seat: { did: ["You scouted the landing for tracks."], rest: ["Tamsin bargained with Old Mara."] }, read: false });
    recapStore.saveSeat({
      campaignId: table.id,
      number: 1,
      userId: player.id,
      characterId: hero.id,
      characterName: "Tamsin Holt",
      seat: { did: ["You hailed Old Mara and asked the ferry's price.", "You learned she wants the silver bell from the drowned chapel."], rest: ["Wren scouted the landing for tracks."] },
      read: false,
    });
    recapReady[viewport] = { id: table.id, title, hero: hero.id };
  }
}

// A session recap's Discord post (src/lib/discord/recap-post.ts), at tables a
// person runs, so every recap waits for the GM: one waiting to be read and
// posted, one posted and edited since (Update the post), and one whose
// webhook Discord said is gone. The rows are written as the poster writes
// them: the run never reaches Discord, and nothing here presses Post.
const discordRecaps = {};
{
  const { publishPersisted } = await import("../../src/lib/events.ts");
  const recapStore = await import("../../src/lib/db/session-recaps.ts");
  const discordStore = await import("../../src/lib/db/discord.ts");
  // A webhook address of the right shape that names no real channel.
  const webhook = `https://discord.com/api/webhooks/100000000000004321/${"seed".repeat(16)}`;
  for (const viewport of ["desktop", "phone"]) {
    discordRecaps[viewport] = {};
    for (const [kind, name] of [["review", "The Ferry Post"], ["changed", "The Bell Ledger"], ["gone", "The Silent Channel"]]) {
      const title = `${name} (${viewport})`;
      const table = campaigns.createCampaign(world.owner.id, {
        title,
        description: "A table that plays on Discord and keeps its story here.",
        theme: "high-fantasy",
        maxPlayers: 4,
        startingLevel: 2,
        difficulty: "normal",
        gameSettings: { ttsEnabled: false },
      });
      const joined = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
      if ("error" in joined) {
        throw new Error(`could not seat the player at ${title}: ${joined.error}`);
      }
      campaigns.setCampaignStatus(table.id, "active");
      campaigns.setDmMode(table.id, "human", world.owner.id);
      const hero = sheets.createSheet(table.id, player.id, 2, heroInput({ name: "Tamsin Holt", class: "fighter", level: 2 }));
      const say = (authorType, content, extra = {}) =>
        messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType, speech: [], content, ...extra });
      say("dm", "Rain hammers the toll bridge. The keeper wants a coin per boot.");
      say("player", "I pay for both of us and ask what lies past the bridge.", { userId: player.id, characterId: hero.id });
      say("dm", "Past the bridge the road climbs to the abbey. The keeper says the bells stopped ringing a week ago. Do you go up tonight?");
      const ended = Date.now() - 60 * 60 * 1000;
      publishPersisted(table.id, "session_ended", { at: ended, userId: world.owner.id, name: world.owner.username, number: 1 });
      say("system", "Session 1 ends.", { glyph: "cue-bell" });
      const endSeq = getDatabase().prepare(`SELECT MAX(seq) AS seq FROM campaign_events WHERE campaign_id = ? AND type = 'session_ended'`).get(table.id).seq;
      recapStore.upsertRecapJob({
        campaignId: table.id,
        number: 1,
        fromSeq: 1,
        toSeq: endSeq,
        startedAt: new Date(ended - 150 * 60 * 1000).toISOString(),
        endedAt: new Date(ended).toISOString(),
        boot: "seed",
      });
      recapStore.saveRecapText(table.id, 1, {
        party: {
          leftOff: "The party stands at the toll bridge in the rain. The abbey bells have been silent for a week, and the road up is dark. Do they climb tonight?",
          inShort: ["Tamsin paid the toll for both travellers.", "The bridge keeper said the abbey bells stopped a week ago.", "The road to the abbey climbs into the dark."],
          story: ["Rain hammered the toll bridge. Tamsin Holt paid the keeper and asked what lay beyond, and heard that the abbey bells had stopped ringing a week ago."],
        },
        gm: { secrets: ["The abbot rang the bells for the last time the night he died."], arcs: [], quests: [] },
        source: "model",
        attendees: [{ userId: player.id, name: player.username, characterId: hero.id, characterName: "Tamsin Holt" }],
      });
      discordStore.setDiscordWebhook(table.id, webhook, "Session recaps");
      if (kind === "review") {
        discordStore.saveRecapPost(table.id, 1, { state: "review" });
      } else {
        discordStore.saveRecapPost(table.id, 1, {
          state: kind === "gone" ? "failed" : "posted",
          messageId: "100000000000009999",
          webhookId: "100000000000004321",
          postedAt: new Date(ended + 5 * 60 * 1000).toISOString(),
          // Older than the recap: it changed after it was posted.
          recapAt: "2000-01-01T00:00:00.000Z",
          ...(kind === "gone" ? { error: "Discord says this channel's webhook no longer exists. Paste a new one in the campaign's settings." } : {}),
        });
        if (kind === "gone") discordStore.markWebhookGone(table.id, webhook);
      }
      discordRecaps[viewport][kind] = { id: table.id, title };
    }
  }
}

// A table with a record to count and lore to paint (the notes wave, P1: the
// tallies and lore-pictures scenario). Two sessions played: the fighter
// landed most of the blows and the last on a bandit, the cleric healed him
// and spent her slots, one natural 20 and one natural 1. Pictures are on, and
// the lore holds an entry with a secret passage. One per viewport.
const TALLIES_TITLE = "The Counted Road";
const talliesTables = {};
{
  const { insertRoll, markRollApplied } = await import("../../src/lib/db/rolls.ts");
  const { insertSheetAudit } = await import("../../src/lib/db/sheet-audit.ts");
  const { insertLoreEntry } = await import("../../src/lib/db/lore.ts");
  const { createEncounter, endEncounter } = await import("../../src/lib/db/encounters.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${TALLIES_TITLE} (${viewport})`,
      description: "Bandits on the old salt road.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const joinedTallies = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in joinedTallies) {
      throw new Error(`could not seat the player at the tallies table: ${joinedTallies.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    campaigns.updateStorySettings(table.id, { imageGenerationEnabled: true });
    const cleric = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Ilsa Brand", class: "cleric", level: 3 }));
    const fighter = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Dorn Vale", class: "fighter", level: 3 }));
    const db = getDatabase();
    const hour = 60 * 60 * 1000;
    const when = (msAgo) => new Date(Date.now() - msAgo).toISOString();
    const encounter = createEncounter(table.id, "Bandits at the ford");
    const bandit = crypto.randomUUID();
    const brute = crypto.randomUUID();
    for (const [id, name, status] of [[bandit, "Bandit", "dead"], [brute, "Bandit Captain", "fled"]]) {
      db.prepare(
        `INSERT INTO encounter_enemies (id, encounter_id, campaign_id, slug, display_name, max_hp, current_hp, ac, status, stat_json, created_at, updated_at)
         VALUES (?, ?, ?, 'bandit', ?, 11, 0, 12, ?, '{}', ?, ?)`,
      ).run(id, encounter.id, table.id, name, status, when(3 * hour), when(3 * hour));
    }
    endEncounter(encounter.id, "victory");
    const rolled = (sheet, kind, total, msAgo, extra = {}) => {
      const stored = insertRoll({
        campaignId: table.id,
        characterId: sheet.id,
        requestedBy: "player",
        kind,
        attacker: { kind: "sheet", id: sheet.id, name: sheet.name },
        result: { expression: kind === "damage" ? "1d8+3" : "1d20+5", total, terms: [], ...(extra.crit ? { crit: extra.crit } : {}) },
        detail: extra.detail ?? "Longsword",
        ...(extra.parts ? { parts: extra.parts } : {}),
      });
      if (extra.landOn) markRollApplied(stored.id, extra.landOn);
      db.prepare(`UPDATE rolls SET created_at = ? WHERE id = ?`).run(when(msAgo), stored.id);
    };
    const changed = (sheet, kind, delta, msAgo) => {
      const entry = insertSheetAudit({ campaignId: table.id, characterId: sheet.id, kind, delta, reason: "seeded", seq: campaigns.allocateSeq(table.id) });
      db.prepare(`UPDATE sheet_audit SET created_at = ? WHERE id = ?`).run(when(msAgo), entry.id);
    };
    // Session 1, three hours ago.
    rolled(fighter, "attack", 25, 3 * hour, { crit: "nat20" });
    rolled(fighter, "damage", 14, 3 * hour - 1000, { landOn: brute });
    rolled(fighter, "damage", 9, 3 * hour - 60_000, { landOn: bandit });
    rolled(cleric, "saving_throw", 3, 3 * hour - 90_000, { crit: "nat1", detail: "WIS save" });
    changed(fighter, "apply_damage", { amount: 8, currentHp: 20 }, 3 * hour - 120_000);
    changed(cleric, "use_spell_slot", { level: 1, spell: "Cure Wounds" }, 3 * hour - 150_000);
    changed(fighter, "heal", { amount: 7, restored: 7, newHp: 27, by: cleric.id }, 3 * hour - 150_000);
    // Between them, the session's end and the next one's start.
    const { endSession, startSession } = await import("../../src/lib/dm/session-hold.ts");
    endSession(table.id, { id: world.owner.id, username: "Lead" });
    startSession(table.id, { id: world.owner.id, username: "Lead" });
    db.prepare(`UPDATE campaign_events SET created_at = ? WHERE campaign_id = ? AND type = 'session_ended'`).run(when(2 * hour), table.id);
    db.prepare(`UPDATE campaign_events SET created_at = ? WHERE campaign_id = ? AND type = 'session_started'`).run(when(hour), table.id);
    // Session 2, under way.
    rolled(fighter, "damage", 11, 30 * 60_000, { landOn: brute });
    changed(cleric, "use_spell_slot", { level: 1, spell: "Bless" }, 20 * 60_000);
    changed(fighter, "heal", { amount: 5, restored: 5, newHp: 30, by: cleric.id }, 10 * 60_000);
    insertLoreEntry({
      campaignId: table.id,
      category: "history",
      title: "The Drowned Bell",
      body: "A bronze bell hangs under the ford's chain, green with age. Fishers say it rings before a storm.\n\n:::secret\nThe ferryman rings it to call the bandits.\n:::",
      tags: [],
    });
    talliesTables[viewport] = { id: table.id, title: `${TALLIES_TITLE} (${viewport})`, fighter: fighter.id, cleric: cleric.id };
  }
}

// A kitchen-table campaign whose second session was recorded with one
// microphone and told apart into voices (the speaker-separation scenario):
// written down, and waiting for the GM to say who the voices are. The first
// sounds like the player, named in an earlier session; nobody knows the
// second. The GM's own voice print is kept from that earlier session, so
// the table's settings offer to forget it. One per viewport.
const voicesTables = {};
{
  const uploadsDb = await import("../../src/lib/db/session-uploads.ts");
  const voicePrints = await import("../../src/lib/db/voice-prints.ts");
  const { insertUploadLines } = await import("../../src/lib/db/voice-transcript.ts");
  const { wavBytes } = await import("../../src/lib/speaker-separation/voices-logic.ts");
  const print = (axis) => Float32Array.from({ length: 8 }, (_, index) => (index === axis ? 1 : 0));
  const voiceSound = (frequency) =>
    Float32Array.from({ length: 16_000 * 3 }, (_, index) => 0.25 * Math.sin((2 * Math.PI * frequency * index) / 16_000) * (0.55 + 0.45 * Math.sin((2 * Math.PI * 4 * index) / 16_000)));
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `The Oak Table (${viewport})`,
      description: "A campaign played around an oak table, recorded on one phone.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 1,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const joined = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in joined) throw new Error(`could not seat the player at the oak table: ${joined.error}`);
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, player.id, 1, heroInput({ name: "Mara Quill", class: "rogue", level: 1 }));
    const playedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
    const upload = uploadsDb.createUpload({
      campaignId: table.id,
      createdBy: world.owner.id,
      kind: "upload",
      status: "waiting",
      playedAt,
      attendees: [world.owner.id, player.id],
      files: [{ name: "friday.m4a", stored: "upload.audio", bytes: 0, track: "", seconds: 9000 }],
    });
    uploadsDb.updateUpload(upload.id, { totalSeconds: 9000, doneSeconds: 9000, engine: "Whisper", progress: { heard: true, askedNames: true } });
    const mara = { kind: "member", userId: player.id, label: "Mara Quill" };
    voicePrints.storeUploadVoices(
      upload.id,
      [
        { voice: 1, print: print(0), seconds: 2460, guess: { choice: mara, likeness: 0.84 } },
        { voice: 2, print: print(1), seconds: 3720, guess: null },
        { voice: 3, print: print(2), seconds: 410, guess: null },
      ],
      [[-1, 10]],
    );
    // Beside the world.sqlite the server opens, not the seed's scratch copy,
    // which enforce-world removes on exit.
    const folder = path.join(out, "session-voices", upload.id);
    fs.mkdirSync(folder, { recursive: true });
    [180, 120, 260].forEach((frequency, index) => fs.writeFileSync(path.join(folder, `voice-${index + 1}.wav`), wavBytes(voiceSound(frequency))));
    voicePrints.setVoiceSamples(upload.id, [1, 2, 3], true);
    const at = (seconds) => new Date(Date.parse(playedAt) + seconds * 1000).toISOString();
    insertUploadLines(table.id, upload.id, [
      { userId: player.id, speaker: "Mara Quill", track: "", voice: 1, text: "I pick the lock on the cellar door, quietly.", startedAt: at(40), endedAt: at(44) },
      { userId: "", speaker: "Speaker 2", track: "", voice: 2, text: "The lock clicks open, and something below stops moving.", startedAt: at(46), endedAt: at(51) },
      { userId: "", speaker: "Speaker 3", track: "", voice: 3, text: "Wait, are we sure we want to go down there?", startedAt: at(53), endedAt: at(56) },
      { userId: player.id, speaker: "Mara Quill", track: "", voice: 1, text: "Too late now. I light the lantern and go first.", startedAt: at(58), endedAt: at(62) },
      { userId: "", speaker: "Speaker 2", track: "", voice: 2, text: "Roll me a Dexterity saving throw as the stairs give way.", startedAt: at(64), endedAt: at(69) },
    ]);
    // The GM was named in an earlier session at this table.
    voicePrints.keepPrint(table.id, "earlier-session", 2, { owner: `member:${world.owner.id}`, userId: world.owner.id }, print(1), 1800);
    voicesTables[viewport] = { id: table.id, title: `The Oak Table (${viewport})`, uploadId: upload.id };
  }
}

// A table that plays one character each, in play, where the lead's level 4
// hero has died (the fallen-hero scenario): the lead keeps the table and is
// offered a new hero at level 4 while the other player's hero plays on. One
// per viewport, since seating the replacement ends the state it checks.
const fallenTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `The Fallen Watch (${viewport})`,
    description: "A barrow road at dusk, one of the party already lost to it.",
    theme: "high-fantasy",
    maxPlayers: 4,
    startingLevel: 1,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, multiCharacter: "off" },
  });
  const joinedFallen = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in joinedFallen) {
    throw new Error(`could not seat the player at the fallen table: ${joinedFallen.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const fallen = sheets.createSheet(table.id, world.owner.id, 4, heroInput({ name: "Ilsa Marr", class: "rogue", level: 4 }));
  sheets.patchSheet(fallen.id, { currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  sheets.createSheet(table.id, player.id, 4, heroInput({ name: "Oren Dusk", class: "fighter", level: 4 }));
  messages.insertCampaignMessage({
    campaignId: table.id,
    seq: campaigns.allocateSeq(table.id),
    authorType: "dm",
    speech: [],
    content: "Ilsa falls on the barrow road, and the wights fall back into the dark. Oren kneels beside her.",
  });
  fallenTables[viewport] = table.id;
}

// A table well into its story that the lead joins while it is in play (the
// story-so-far scenario): four closed chapters over two acts, the first act
// ended with its recap, a fifth chapter open, and the lead a member with no
// hero yet. The player runs it, so the lead comes in by the invite code as
// any newcomer does. Nothing in the scenario changes it: one for both
// viewports.
const STORY_SO_FAR_TITLE = "The Lantern Road";
const storySoFarTable = campaigns.createCampaign(player.id, {
  title: STORY_SO_FAR_TITLE,
  description: "A long road north, already four chapters old.",
  theme: "high-fantasy",
  maxPlayers: 4,
  startingLevel: 3,
  difficulty: "normal",
  gameSettings: { ttsEnabled: false, midGameJoinOpen: true },
});
{
  const chapterRows = await import("../../src/lib/db/chapters.ts");
  const arcLogic = await import("../../src/lib/dm/arc-logic.ts");
  const tableId = storySoFarTable.id;
  campaigns.setCampaignStatus(tableId, "active");
  sheets.createSheet(tableId, player.id, 3, heroInput({ name: "Maren Voss", class: "ranger", level: 3 }));
  const narrate = (content) =>
    messages.insertCampaignMessage({ campaignId: tableId, seq: campaigns.allocateSeq(tableId), authorType: "dm", speech: [], content }).seq;
  const closed = [
    {
      act: 1,
      title: "The Toll at Harrow Bridge",
      line: "The warden of Harrow Bridge names his price: a song, sung true, for each traveller who crosses.",
      summary: "Maren reached Harrow Bridge with the lantern-maker's letter and found the warden taking tolls in songs. She paid with her mother's lullaby and learned that the lanterns along the north road had been going out one by one.",
      highlights: ["Maren paid the bridge toll with her mother's lullaby."],
    },
    {
      act: 1,
      title: "Nine Dark Lanterns",
      line: "The ninth lantern post stands cold. Something has scraped the glass clean from the inside.",
      summary: "North of the bridge Maren counted nine dead lanterns and tracked the thing that emptied them to a culvert under the road. It fled from her torch, and it left a child's shoe behind.",
      highlights: ["Maren found a child's shoe where the lantern-eater had nested."],
    },
    {
      act: 2,
      title: "The Chandler's Daughter",
      line: "In Tallow Row the chandler will not say her daughter's name, and every window is shuttered by noon.",
      summary: "In Tallow Row the chandler admitted that her daughter Wick had walked out with the last lit lantern eleven nights ago. The town had agreed not to speak of it.",
      highlights: ["The chandler admitted her daughter Wick took the last lit lantern north."],
    },
    {
      act: 2,
      title: "What the Fen Keeps",
      line: "The fen takes the road a mile past the last house. A single light moves out on the water.",
      summary:
        "Maren followed Wick's light into the fen and found the girl alive, tending a ring of stolen flames around a drowned shrine. Wick would not leave: the lights, she said, were all that kept *the sleeper* under the water asleep.\n\nMaren promised to find another way to keep it sleeping, and Wick gave her three nights before she lit the last lantern for good.",
      highlights: ["Wick is alive, and keeping something asleep under the fen.", "Maren has three nights to find another way."],
    },
  ];
  for (const entry of closed) {
    narrate(entry.line);
    const seqEnd = narrate("The road waits to see what Maren does next.");
    chapterRows.closeChapterRow(chapterRows.ensureOpenChapter(tableId).id, {
      title: entry.title,
      summary: entry.summary,
      highlights: entry.highlights,
      seqEnd,
      act: entry.act,
      saga: 1,
    });
  }
  const open = chapterRows.ensureOpenChapter(tableId);
  chapterRows.setChapterAct(open.id, 2, 1);
  campaigns.setStoryArc(
    tableId,
    arcLogic.normalizeStoryArc({
      premise: "STORY-SECRET the sleeper under the fen is the lantern-maker's first apprentice.",
      antagonist: "STORY-SECRET the lantern-maker",
      acts: 2,
      beats: [
        { text: "STORY-SECRET the dark lanterns lead north", status: "done", act: 1 },
        { text: "STORY-SECRET the sleeper stirs", status: "active", act: 2 },
      ],
      actRecaps: [
        {
          act: 1,
          sagaIndex: 1,
          title: "The Dark Road",
          recap: "You carried the lantern-maker's letter north, paid the warden of Harrow Bridge in song, and found the road's lanterns emptied one by one by something that fears fire.",
        },
      ],
    }),
  );
  narrate("First night of three. Back in Tallow Row the chandler has every candle in the shop burning, and a stranger is waiting at her counter.");
  narrate("The stranger turns as the door opens. Rain runs from a hood the colour of lamp oil.");
  const cameIn = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(tableId).inviteCode);
  if ("error" in cameIn) {
    throw new Error(`could not bring the lead into ${STORY_SO_FAR_TITLE} in play: ${cameIn.error}`);
  }
}

// Issue #622: a hero lies dying outside a fight at a person's table. The GM
// passes time from the console, the clock rolls the hero's death saves, and
// the event log reverts the turn with its hours. One per viewport, since the
// scenario reverts turns on it.
const clockTables = {};
for (const viewport of ["desktop", "phone"]) {
  const table = campaigns.createCampaign(world.owner.id, {
    title: `Clock Table (${viewport})`,
    description: "A hero bleeding out on the moor road while the night wears on.",
    theme: "high-fantasy",
    maxPlayers: 4,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, dmMode: "human" },
  });
  // Seated in the lobby: a table in play turns a newcomer away.
  const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
  if ("error" in seated) {
    throw new Error(`could not seat the player at the clock table: ${seated.error}`);
  }
  campaigns.setCampaignStatus(table.id, "active");
  const hero = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Corra Venn", class: "fighter", level: 3 }));
  sheets.patchSheet(hero.id, { currentHp: 0, deathSaves: { successes: 0, failures: 0, stable: false, dead: false } });
  clockTables[viewport] = { id: table.id, hero: hero.id, heroName: hero.name };
}

// The campaign's chapters on its world's Timeline (timeline-chapters
// scenario): a table the lead runs with the AI, three chapters closed over
// two acts (the second closed with no date), a fourth open, and a world with
// one calendar and one dated event. One per viewport, since the scenario
// keeps a chapter as an event.
const chapterLineTables = {};
{
  const chapterRows = await import("../../src/lib/db/chapters.ts");
  const worldRows = await import("../../src/lib/db/world-forge.ts");
  const clockRows = await import("../../src/lib/db/clock.ts");
  const { toInstant } = await import("../../src/lib/dm/calendar.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Chapter Line (${viewport})`,
      description: "A salt road with three chapters behind it.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Odalys Brine", class: "cleric", level: 3 }));
    const narrate = (content) =>
      messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content }).seq;
    // The first and third closed with the clock's moment on record, a year
    // apart; the second as chapters closed before moments were kept. The
    // table's clock stands in its second year.
    const { calendar } = clockRows.getClock(table.id);
    const closed = [
      { act: 1, title: "The Salt Gate", clockLabel: "Day 2 of Harvestmoon, dusk", clockInstant: toInstant(calendar, { year: calendar.epochYear, month: 9, day: 2, hour: 19 }), summary: "Odalys reached the Salt Gate as the tide bell rang and found the gatewardens gone. She raised the gate alone and let the last caravan through before the water came." },
      { act: 1, title: "Low Water", clockLabel: "", summary: "With the tide out, the old causeway showed. Odalys walked it to the drowned chapel and brought back the warden's ledger." },
      { act: 2, title: "The Warden's Ledger", clockLabel: "Day 9 of Harvestmoon, midnight", clockInstant: toInstant(calendar, { year: calendar.epochYear + 1, month: 9, day: 9 }), summary: "The ledger named the buyer of the gate's keys: the harbourmaster of Brinehold. Odalys read it aloud in the square, and the town shut its doors to her.\n\nShe left by the north road before dawn." },
    ];
    for (const entry of closed) {
      narrate(`${entry.title} begins.`);
      const seqEnd = narrate("The road waits to see what Odalys does next.");
      chapterRows.closeChapterRow(chapterRows.ensureOpenChapter(table.id).id, { title: entry.title, summary: entry.summary, highlights: [], seqEnd, clockLabel: entry.clockLabel, clockInstant: entry.clockInstant, act: entry.act, saga: 1 });
    }
    clockRows.setClockInstant(table.id, toInstant(calendar, { year: calendar.epochYear + 1, month: 9, day: 12, hour: 8 }));
    chapterRows.setChapterAct(chapterRows.ensureOpenChapter(table.id).id, 2, 1);
    narrate("The north road climbs out of the salt flats.");
    const doc = worldRows.getWorldDoc(table.id);
    doc.calendars = [{ id: "cal_tides", name: "Reckoning of Tides", abbrev: "RT", epochOffset: 0, notes: "" }];
    doc.events = [
      { id: "ev_gate", title: "The Salt Gate is raised", body: "Brinehold walls off the tide.", era: "", when: { calendarId: "cal_tides", yearNum: 212, year: "" }, refs: [], canon: "canon" },
      { id: "ev_keys", title: "The gate's keys change hands", body: "Sold in secret, to a buyer nobody names.", era: "", when: { calendarId: "cal_tides", yearNum: 215, year: "" }, refs: [], canon: "canon" },
    ];
    worldRows.saveWorldDoc(table.id, doc);
    chapterLineTables[viewport] = { id: table.id };
  }
}

// The 2026-11-15 rules audit's new GM console fields and a pet's conditions
// on the party panel (139-console-audit-fields), one table per viewport the
// lead runs: a wizard whose cat lies restrained under a weighted net, in a
// fight with two goblins the wizard leads off. The scenario only opens forms.
const auditFields = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Audit Fields Table (${viewport})`,
      description: "A wizard, her cat and two goblins in a wine cellar.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    // Seated in the lobby: a table in play turns a newcomer away.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the audit fields table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Maelis Thorn", class: "wizard", level: 5, maxHp: 30 }));
    const run = async (name, args) => {
      const result = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, { name, args });
      if (!result.ok) {
        throw new Error(`the audit fields table's ${name} failed: ${result.error}`);
      }
    };
    await run("summon_pet", { characterId: hero.id, kind: "other", form: "cat", name: "Soot" });
    // The goblins' initiative (one roll for the pair), then the wizard's.
    clearDice();
    dice(1, 20);
    await run("start_encounter", { enemies: [{ monster: "goblin", count: 2 }] });
    clearDice();
    // DC 30 is past any cat's Dexterity save: the net holds it.
    dice(2);
    await run("cast_at_player", { characterId: hero.id, petName: "Soot", saveAbility: "dex", dc: 30, condition: "restrained", rounds: 10, source: "a weighted net" });
    clearDice();
    const soot = sheets.getSheetById(hero.id)?.pets?.find((pet) => pet.name === "Soot");
    if (!soot?.conditions?.includes("restrained")) {
      throw new Error(`the audit fields table's cat is not restrained: ${JSON.stringify(soot ?? null)}`);
    }
    auditFields[viewport] = { id: table.id, hero: hero.id, heroName: hero.name, pet: soot.name };
  }
}

// The fight rules pass's line at the table (187-console-fight-rules), one
// table per viewport: a cleric with hammer and shield in hand leads off a
// fight with a goblin and casts Guidance, so the hammer goes away with the
// free object interaction and the chat says so. The scenario only reads it.
const fightRules = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const { cleric } = await import("../lib/enforce-spells.mjs");
  const { TRAINED } = await import("../lib/enforce-combat.mjs");
  const messages = await import("../../src/lib/db/messages.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Fight Rules Table (${viewport})`,
      description: "A cleric with full hands and a goblin on the stair.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    // Seated in the lobby: a table in play turns a newcomer away.
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the fight rules table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(
      table.id,
      player.id,
      3,
      heroInput(
        cleric(3, {
          name: "Tobin",
          maxHp: 24,
          proficiencies: TRAINED,
          equipment: [
            { name: "Warhammer", qty: 1, equipped: true },
            { name: "Shield", qty: 1, equipped: true },
            { name: "Chain Mail", qty: 1, equipped: true },
          ],
        }),
      ),
    );
    const run = async (name, args) => {
      const result = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, { name, args });
      if (!result.ok) {
        throw new Error(`the fight rules table's ${name} failed: ${result.error}`);
      }
    };
    // The goblin's initiative, then the cleric's: he leads off.
    clearDice();
    dice(1, 20);
    await run("start_encounter", { enemies: [{ monster: "goblin", count: 1 }] });
    clearDice();
    await run("cast_buff", { characterId: hero.id, spell: "Guidance", targetCharacterIds: [hero.id] });
    const line = `${hero.name} puts Warhammer away to cast Guidance.`;
    if (!messages.listAllMessages(table.id).some((message) => message.authorType === "system" && message.content === line)) {
      throw new Error(`the fight rules table's chat lacks "${line}"`);
    }
    fightRules[viewport] = { id: table.id, hero: hero.id, heroName: hero.name, line };
  }
}

// The 2026-11-16 rules audit's new controls (142-audit-1116-controls), two
// tables per viewport.
// The Lantern Table, which the player runs and the lead plays: her paladin on
// her turn with two kinds of spell slot, a longsword in hand and a hand
// crossbow with +1 bolts in her pack (one hand each, so the crossbow can be
// drawn beside the sword), a goblin beside her, and the companion asleep
// from Sleep on the far side of the diagonal run of wall that pinches the
// corner between their squares. The GM's teleports bring him beside her (the
// Wake card) and send him off; the goblin's walk away asks Strike and smite.
// The Owl Table, which the lead runs: the player's wizard with an owl
// familiar, a longbow and +1 Arrows, in a fight with a goblin, for the
// console's Ammunition, Their pet, Their familiar helps and the Wake action.
const audit1116 = {};
const audit1116Titles = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  const { createCompanionUser } = await import("../../src/lib/db/users.ts");
  const ARMED = { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"] };
  const tableFor = (title, gm, seated) => {
    const table = campaigns.createCampaign(gm.id, {
      title,
      description: "A cellar, a sleeping friend and a goblin.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const joined = campaigns.joinByInviteCode(seated.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in joined) {
      throw new Error(`could not seat a player at ${title}: ${joined.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    audit1116Titles[table.id] = title;
    return table;
  };
  const run = async (table, gm, name, args) => {
    const result = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: gm.id }, { name, args });
    if (!result.ok) {
      throw new Error(`${audit1116Titles[table.id]}'s ${name} failed: ${result.error}`);
    }
    return result;
  };
  // A fight with one goblin on an open board; `walls` are squares from the
  // board's middle, and the pointer is on `refId`'s turn with nothing spent.
  const fight = async (table, gm, refId, walls = []) => {
    await run(table, gm, "start_encounter", { enemies: [{ monster: "goblin", count: 1 }] });
    await keepOpeningRolls(table.id);
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    const [cx, cy] = [Math.floor(board.width / 2), Math.floor(board.height / 2)];
    const terrain = [...".".repeat(board.width * board.height)];
    for (const [dx, dy] of walls) terrain[(cy + dy) * board.width + cx + dx] = "#";
    maps.setBattleMapTerrain(board.id, terrain.join(""));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [goblin] = encounterRows.listEnemies(encounter.id);
    // Hardy enough that nothing under the scenario ends the fight.
    getDatabase().prepare("UPDATE encounter_enemies SET max_hp = 200, current_hp = 200 WHERE id = ?").run(goblin.id);
    maps.listTokens(board.id).forEach((token, index) => maps.moveToken(token.id, 1 + index, board.height - 2, 0));
    const place = (ref, dx, dy) => maps.moveToken(maps.getTokenByRef(board.id, ref).id, cx + dx, cy + dy, 0);
    const index = encounter.order.findIndex((entry) => (entry.characterId ?? entry.enemyId) === refId);
    encounterRows.saveEncounter({ ...encounter, orderReady: true, round: Math.max(2, encounter.round), turnIndex: index, turnBudget: null, surprisedIds: [], reactionsUsed: [], legendary: { ...encounter.legendary, due: [] } });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    return { goblin, place, cx, cy };
  };
  for (const viewport of ["desktop", "phone"]) {
    // ---- the Lantern Table ----
    const lantern = tableFor(`Lantern Table (${viewport})`, player, world.owner);
    const idra = sheets.createSheet(lantern.id, world.owner.id, 5, heroInput({
      name: "Idra Vane", class: "paladin", level: 5, maxHp: 44, abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 14 },
      proficiencies: ARMED,
      equipment: [{ name: "Longsword", qty: 1, equipped: true }, { name: "Hand Crossbow", qty: 1 }, { name: "Crossbow Bolts", qty: 20 }, { name: "+1 Crossbow Bolts", qty: 5 }],
      spellcasting: { ability: "cha", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: [], cantrips: [] },
    }));
    const brynBot = createCompanionUser("Bryn Hollow");
    const bryn = sheets.createSheet(lantern.id, brynBot.id, 5, heroInput({ name: "Bryn Hollow", class: "bard", level: 5, maxHp: 33 }));
    sheets.markSheetAsCompanion(bryn.id, "party", "Sings badly and fights well.");
    // Idra at the middle, the goblin on her left, Bryn diagonally below
    // right of her with wall on the two squares that corner touches.
    const { goblin, place, cx, cy } = await fight(lantern, player, idra.id, [[1, 0], [0, 1]]);
    place(idra.id, 0, 0);
    place(goblin.id, -1, 0);
    place(bryn.id, 1, 1);
    sheets.patchSheet(bryn.id, {
      conditions: ["unconscious", "prone"],
      conditionMeta: { unconscious: { spell: "Sleep", source: goblin.id, rounds: 10, endsOnDamage: true }, prone: { source: goblin.id } },
    });
    // ---- the Owl Table ----
    const owl = tableFor(`Owl Table (${viewport})`, world.owner, player);
    const odile = sheets.createSheet(owl.id, player.id, 5, heroInput({
      name: "Odile Fenwick", class: "wizard", level: 5, maxHp: 28, abilities: { int: 16, dex: 14 },
      // Find Familiar's 10 gp of charcoal, incense and herbs.
      gold: 50,
      equipment: [{ name: "Component pouch", qty: 1 }, { name: "Longbow", qty: 1 }, { name: "Arrows", qty: 20 }, { name: "+1 Arrows", qty: 5 }],
      spellcasting: { ability: "int", slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } }, known: [], prepared: ["Find Familiar", "Sleep"], cantrips: [], spellbook: ["Find Familiar", "Sleep"] },
    }));
    await run(owl, world.owner, "summon_pet", { characterId: odile.id, kind: "familiar", form: "owl", name: "Hoot" });
    const hoot = sheets.getSheetById(odile.id)?.pets?.find((pet) => pet.name === "Hoot");
    if (!hoot) {
      throw new Error(`the owl table's familiar is missing: ${JSON.stringify(sheets.getSheetById(odile.id)?.pets ?? null)}`);
    }
    await fight(owl, world.owner, odile.id);
    audit1116[viewport] = {
      lantern: { id: lantern.id, hero: idra.id, sleeper: bryn.id, sleeperName: bryn.name, goblin: goblin.id, goblinName: goblin.displayName, cx, cy },
      owl: { id: owl.id, hero: odile.id, heroName: odile.name, pet: hoot.name },
    };
  }
}

// Issue 685, gap 4: a table the lead runs as its GM, in a fight on the
// player's wizard's turn, so her Web card waits in the console's "Waiting on
// you" list and the GM resolves it as played. One per viewport, since the
// card is answered once.
const RESOLVE_TITLE = "Resolve Table";
const resolveTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `${RESOLVE_TITLE} (${viewport})`,
      description: "A goblin in a lane and a wizard with a web to spin.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) {
      throw new Error(`could not seat the player at the resolve table: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const iris = sheets.createSheet(
      table.id,
      player.id,
      5,
      heroInput({
        name: "Iris Vane",
        class: "wizard",
        level: 5,
        maxHp: 27,
        abilities: { int: 16, dex: 14 },
        equipment: [{ name: "Dagger", qty: 1 }, { name: "Component pouch", qty: 1 }],
        spellcasting: {
          ability: "int",
          slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } },
          known: [],
          prepared: ["Web"],
          cantrips: [],
          spellbook: ["Web"],
        },
      }),
    );
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 1 }] },
    });
    if (!started.ok) {
      throw new Error(`the resolve table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    // Iris at (2,6), the goblin at (10,6): the web goes on (5,4), in range
    // and on nobody (the scenario's card names that square).
    for (const token of maps.listTokens(board.id)) {
      maps.moveToken(token.id, token.refId === iris.id ? 2 : 10, 6, 0);
    }
    const place = encounter.order.findIndex((entry) => entry.characterId === iris.id);
    if (place < 0) {
      throw new Error("the resolve table's wizard has no place in the order");
    }
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(1, encounter.round),
      turnIndex: place,
      turnBudget: null,
      legendary: { ...encounter.legendary, due: [] },
    });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    resolveTables[viewport] = { id: table.id, iris: iris.id };
  }
}

// A fighter's Ring of Spell Storing in the Hand (scenario 122-ring-cards): a table
// the lead runs and plays at, so a card resolves as it is played, in a fight on
// the fighter's turn with two goblins beside them. One per viewport: the spells go.
const ringTables = {};
// Spells magic items cast, in the Hand (scenario 123-item-cards): a fighter with a
// wand and a scroll they cannot read, and a wizard with a staff, a wand and a scroll.
const itemTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  // Two goblins beside the hero, on the hero's turn: a person's table shows the
  // Hand only in a fight, and Hold Person can take one and leave one to swing.
  const ringFight = async (campaignId, heroId) => {
    const started = await invokeEngine(campaigns.getCampaignById(campaignId), { kind: "human", userId: world.owner.id }, {
      name: "start_encounter",
      args: { enemies: [{ monster: "goblin", count: 2 }] },
    });
    if (!started.ok) {
      throw new Error(`the ring table's fight did not start: ${started.error}`);
    }
    const encounter = encounterRows.getActiveEncounter(campaignId);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    let rank = 0;
    for (const token of maps.listTokens(board.id)) {
      if (token.refId === heroId) maps.moveToken(token.id, 5, 6, 0);
      else maps.moveToken(token.id, 6, 5 + rank++, 0);
    }
    const place = encounter.order.findIndex((entry) => entry.characterId === heroId);
    if (place < 0) {
      throw new Error("the ring table's hero has no place in the order");
    }
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(1, encounter.round),
      turnIndex: place,
      turnBudget: null,
      legendary: { ...encounter.legendary, due: [] },
    });
    campaigns.setFloor(campaignId, initiativeFloorFor(campaignId) ?? { mode: "open" });
  };
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Ring Table (${viewport})`,
      description: "Goblins in a lane and a ring that holds three spells.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    campaigns.setCampaignStatus(table.id, "active");
    const hero = sheets.createSheet(
      table.id,
      world.owner.id,
      5,
      heroInput({
        name: "Corin Ashvale",
        class: "fighter",
        level: 5,
        maxHp: 44,
        equipment: [
          { name: "Longsword", qty: 1, equipped: true },
          {
            name: "Ring of Spell Storing",
            qty: 1,
            equipped: true,
            attuned: true,
            storedSpells: [
              { spell: "Knock", level: 2, saveDc: 15, attackBonus: 7, by: "Iris" },
              { spell: "Hold Person", level: 2, saveDc: 15, attackBonus: 7, by: "Iris" },
              { spell: "Shield", level: 1, saveDc: 15, attackBonus: 7, by: "Iris" },
            ],
          },
        ],
      }),
    );
    await ringFight(table.id, hero.id);
    // A wizard whose own spells fold Spells and whose gear folds
    // Items, so the ring's cards are under both.
    const study = campaigns.createCampaign(world.owner.id, {
      title: `Ring Study (${viewport})`,
      description: "A wizard's study and a ring on the desk.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    campaigns.setCampaignStatus(study.id, "active");
    const wizardHero = sheets.createSheet(
      study.id,
      world.owner.id,
      5,
      heroInput({
        name: "Maren Oake",
        class: "wizard",
        level: 5,
        abilities: { int: 16 },
        equipment: [
          { name: "Dagger", qty: 1, equipped: true },
          { name: "Ring of Spell Storing", qty: 1, equipped: true, attuned: true, storedSpells: [{ spell: "Knock", level: 2, saveDc: 15, attackBonus: 7 }, { spell: "Hold Person", level: 2, saveDc: 15, attackBonus: 7 }] },
        ],
        spellcasting: {
          ability: "int",
          slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 } },
          known: [],
          prepared: ["Shield", "Sleep", "Magic Missile", "Mage Armor"],
          cantrips: [],
          spellbook: ["Shield", "Sleep", "Magic Missile", "Mage Armor"],
        },
      }),
    );
    await ringFight(study.id, wizardHero.id);
    ringTables[viewport] = { id: table.id, hero: hero.id, study: study.id };

    const itemTable = campaigns.createCampaign(world.owner.id, {
      title: `Item Table (${viewport})`,
      description: "Goblins in a lane, a borrowed wand and a scroll in a script nobody here reads.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    campaigns.setCampaignStatus(itemTable.id, "active");
    const scrollRow = (spell) => ({ name: `Spell Scroll (${spell})`, qty: 1, tags: ["consumable", "scroll", "carried"], spell });
    const itemHero = sheets.createSheet(
      itemTable.id,
      world.owner.id,
      5,
      heroInput({
        name: "Dov Harrow",
        class: "fighter",
        level: 5,
        maxHp: 44,
        equipment: [{ name: "Longsword", qty: 1, equipped: true }, { name: "Wand of Magic Missiles", qty: 1, charges: 5 }, scrollRow("Magic Missile")],
      }),
    );
    await ringFight(itemTable.id, itemHero.id);
    const itemStudy = campaigns.createCampaign(world.owner.id, {
      title: `Item Study (${viewport})`,
      description: "A wizard with a staff, a wand and one scroll left.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    campaigns.setCampaignStatus(itemStudy.id, "active");
    const itemMage = sheets.createSheet(
      itemStudy.id,
      world.owner.id,
      5,
      heroInput({
        name: "Sera Vane",
        class: "wizard",
        level: 5,
        abilities: { int: 16 },
        equipment: [
          { name: "Dagger", qty: 1, equipped: true },
          { name: "Staff of Fire", qty: 1, equipped: true, attuned: true, charges: 7 },
          { name: "Wand of Magic Missiles", qty: 1, charges: 3 },
          scrollRow("Magic Missile"),
        ],
        spellcasting: {
          ability: "int",
          slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 } },
          known: [],
          prepared: ["Shield", "Sleep", "Thunderwave", "Mage Armor"],
          cantrips: [],
          spellbook: ["Shield", "Sleep", "Thunderwave", "Mage Armor"],
        },
      }),
    );
    await ringFight(itemStudy.id, itemMage.id);
    itemTables[viewport] = { id: itemTable.id, hero: itemHero.id, study: itemStudy.id, mage: itemMage.id };
  }
}

// Issue 685, round 2 (scenario 115-fight-bench-2): a table per moment, one
// per viewport, since each step plays on its own. At the first four the
// player runs the table and the lead plays (the page is the lead's, on the
// website and in the app); at the rest the lead runs it.
const bench2 = {};
const bench2Titles = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  const { createDmTurn } = await import("../../src/lib/db/dm-turns.ts");
  const { petRef } = await import("../../src/lib/battlemap/pet-ref.ts");
  const { createCompanionUser } = await import("../../src/lib/db/users.ts");
  const { dice, clearDice } = await import("../lib/enforce-world.mjs");
  const slots = () => ({ 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } });
  const tableFor = (title, gm, seated, gameSettings = {}) => {
    const table = campaigns.createCampaign(gm.id, {
      title,
      description: "A bench for the fight's newer controls.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human", ...gameSettings },
    });
    const joined = campaigns.joinByInviteCode(seated.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in joined) {
      throw new Error(`could not seat a player at ${title}: ${joined.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    bench2Titles[table.id] = title;
    return table;
  };
  // A fight on an open board, every token placed by `spots` (refId to its
  // square); the rest in a row along the bottom.
  const fightAt = async (table, gm, enemies, extra = {}) => {
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: gm.id }, { name: "start_encounter", args: { enemies, ...extra } });
    if (!started.ok) {
      throw new Error(`${campaigns.getCampaignById(table.id).title}'s fight did not start: ${started.error}`);
    }
    await keepOpeningRolls(table.id);
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [cx, cy] = [Math.floor(board.width / 2), Math.floor(board.height / 2)];
    maps.listTokens(board.id).forEach((token, index) => maps.moveToken(token.id, 1 + index, board.height - 2, 0));
    const place = (refId, dx, dy) => maps.moveToken(maps.getTokenByRef(board.id, refId).id, cx + dx, cy + dy, 0);
    return { encounter, board, rows: encounterRows.listEnemies(encounter.id), place };
  };
  const named = (rows, slug, index = 0) => rows.filter((enemy) => enemy.slug === slug)[index] ?? (() => { throw new Error(`no ${slug} ${index + 1} in the fight`); })();
  // The pointer on `refId`'s turn, the order in, nothing spent this turn.
  const turnOf = (table, refId, patch = {}) => {
    const encounter = encounterRows.getActiveEncounter(table.id);
    const index = encounter.order.findIndex((entry) => (entry.characterId ?? entry.enemyId) === refId);
    if (index < 0) {
      throw new Error(`${refId} has no place in the order`);
    }
    encounterRows.saveEncounter({
      ...encounter,
      orderReady: true,
      round: Math.max(2, encounter.round),
      turnIndex: index,
      turnBudget: null,
      surprisedIds: [],
      reactionsUsed: [],
      ...patch,
      legendary: { ...encounter.legendary, due: [], ...(patch.legendary ?? {}) },
    });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
  };
  // The goblins' pass as one GM turn, each handed its turn (legendary.due,
  // as end_turn hands them to the AI): each swing lands (the d20's face,
  // then the damage die's), so every hit stays open for a reaction.
  const pass = async (table, swings) => {
    const turn = createDmTurn(table.id, [], "ai");
    for (const [enemyId, targetId, faces, attack] of swings) {
      dice(...faces);
      const out = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "ai", turnId: turn.id }, { name: "enemy_attack", args: { enemyId, targetCharacterId: targetId, ...(attack ? { attack } : {}) } });
      clearDice();
      if (!out.ok) {
        throw new Error(`a goblin's swing at ${table.title} failed: ${out.error}`);
      }
    }
  };
  // The lead's two heroes: Ada, a wizard with Shield, and Bram, a rogue with
  // Uncanny Dodge, both fielded at once.
  const pair = (table) => [
    sheets.createSheet(table.id, world.owner.id, 5, heroInput({
      name: "Ada Quill", class: "wizard", level: 5, maxHp: 30, abilities: { int: 16, dex: 14 },
      spellcasting: { ability: "int", slots: slots(), known: [], prepared: ["Shield"], cantrips: [], spellbook: ["Shield"] },
    })),
    sheets.createSheet(table.id, world.owner.id, 5, heroInput({
      name: "Bram Tallow", class: "rogue", level: 5, maxHp: 30, abilities: { dex: 16 },
      features: [{ name: "Uncanny Dodge", source: "class" }],
    })),
  ];
  for (const viewport of ["desktop", "phone"]) {
    const at = {};
    // ---- 1 and 3: Speaking as, and a companion's reaction card ----
    {
      const table = tableFor(`Reaction Table (${viewport})`, player, world.owner, { multiCharacter: "all_active", companions: "full" });
      const [ada, bram] = pair(table);
      const bot = createCompanionUser("Pip Quickfoot");
      const pip = sheets.createSheet(table.id, bot.id, 5, heroInput({
        name: "Pip Quickfoot", class: "rogue", level: 5, maxHp: 30, abilities: { dex: 16 },
        features: [{ name: "Uncanny Dodge", source: "class" }],
      }));
      sheets.markSheetAsCompanion(pip.id, "party", "Quick, cheerful, and never far from a joke.");
      sheets.setCompanionCommander(pip.id, world.owner.id);
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 2 }]);
      const [g1, g2] = [named(rows, "goblin", 0), named(rows, "goblin", 1)];
      [[ada.id, -4, 0], [bram.id, 0, 0], [g1.id, 1, 0], [pip.id, 4, 0], [g2.id, 5, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, g1.id, { legendary: { due: [g1.id, g2.id] } });
      await pass(table, [[g1.id, bram.id, [15, 3]], [g2.id, pip.id, [15, 3]]]);
      turnOf(table, ada.id);
      at.react = { id: table.id, ada: { id: ada.id, name: ada.name }, bram: { id: bram.id, name: bram.name }, pip: { id: pip.id, name: pip.name } };
    }
    // ---- 2: two hits on each hero, one GM turn ----
    {
      const table = tableFor(`Two Hits Table (${viewport})`, player, world.owner, { multiCharacter: "all_active" });
      const [ada, bram] = pair(table);
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 4 }]);
      const goblins = [0, 1, 2, 3].map((index) => named(rows, "goblin", index));
      [[ada.id, -3, 0], [goblins[0].id, -2, 0], [goblins[1].id, -3, 1], [bram.id, 3, 0], [goblins[2].id, 4, 0], [goblins[3].id, 3, 1]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, goblins[0].id, { legendary: { due: goblins.map((goblin) => goblin.id) } });
      // Ada's two hits are low (14 and 15 against her 12): the +5 of Shield
      // turns both. Bram's land at 19.
      await pass(table, [[goblins[0].id, ada.id, [10, 3]], [goblins[1].id, ada.id, [11, 2]], [goblins[2].id, bram.id, [15, 3]], [goblins[3].id, bram.id, [15, 4]]]);
      turnOf(table, ada.id);
      at.hits = { id: table.id, ada: { id: ada.id, name: ada.name }, bram: { id: bram.id, name: bram.name } };
    }
    // ---- 4: Conjure Animals on the Hand, the druid's turn ----
    {
      const table = tableFor(`Conjure Table (${viewport})`, player, world.owner);
      const fenn = sheets.createSheet(table.id, world.owner.id, 5, heroInput({
        name: "Fenn Alder", class: "druid", level: 5, maxHp: 34, abilities: { wis: 16 },
        equipment: [{ name: "Component pouch", qty: 1 }],
        spellcasting: { ability: "wis", slots: slots(), known: [], prepared: ["Conjure Animals"], cantrips: [] },
      }));
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 1 }]);
      place(fenn.id, -3, 0);
      place(named(rows, "goblin").id, 4, 0);
      turnOf(table, fenn.id);
      at.conjure = { id: table.id, fenn: { id: fenn.id, name: fenn.name } };
    }
    // ---- 4: the sheet's summoning, out of a fight ----
    {
      const table = tableFor(`Familiar Table (${viewport})`, player, world.owner);
      const wren = sheets.createSheet(table.id, world.owner.id, 5, heroInput({
        name: "Wren Hollow", class: "wizard", level: 5, maxHp: 28, abilities: { int: 16 },
        // Gold for Find Familiar's 10 gp of charcoal, incense and herbs.
        gold: 50,
        equipment: [{ name: "Component pouch", qty: 1 }],
        spellcasting: { ability: "int", slots: slots(), known: [], prepared: ["Find Familiar", "Animate Dead"], cantrips: [], spellbook: ["Find Familiar", "Animate Dead"] },
      }));
      at.familiar = { id: table.id, wren: { id: wren.id, name: wren.name } };
    }
    // ---- 5: the GM console's summoning fields, out of a fight ----
    {
      const table = tableFor(`Console Table (${viewport})`, world.owner, player);
      const hale = sheets.createSheet(table.id, player.id, 5, heroInput({
        name: "Hale Brightwater", class: "paladin", level: 5, maxHp: 44, abilities: { str: 16, cha: 14 },
        spellcasting: { ability: "cha", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Find Steed"], cantrips: [] },
      }));
      const corvin = sheets.createSheet(table.id, player.id, 5, heroInput({
        name: "Corvin Ashe", class: "wizard", level: 5, maxHp: 28, abilities: { int: 16 },
        equipment: [{ name: "Component pouch", qty: 1 }],
        spellcasting: { ability: "int", slots: slots(), known: [], prepared: ["Animate Dead"], cantrips: [], spellbook: ["Animate Dead"] },
      }));
      at.console = { id: table.id, hale: { id: hale.id, name: hale.name }, corvin: { id: corvin.id, name: corvin.name } };
    }
    // ---- 6: a gynosphinx at the end of Kara's turn, its lair due ----
    // Its Teleport asks for a square and its Cast a Spell for a spell from
    // its list: the aim bar's two pickers. Two heroes of 13th level, so the
    // fight is within what the table allows.
    {
      const table = tableFor(`Sphinx Table (${viewport})`, world.owner, player, { multiCharacter: "all_active" });
      const kara = sheets.createSheet(table.id, player.id, 13, heroInput({ name: "Kara Venn", class: "fighter", level: 13, maxHp: 120 }));
      const dorn = sheets.createSheet(table.id, player.id, 13, heroInput({ name: "Dorn Ashby", class: "cleric", level: 13, maxHp: 90 }));
      const { rows, place } = await fightAt(table, world.owner, [{ monster: "gynosphinx", count: 1 }], { lair: true });
      const sphinx = named(rows, "gynosphinx");
      [[kara.id, 0, 0], [dorn.id, -2, 1], [sphinx.id, 3, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      // The pack's SRD creatures print no lair; the sphinx is given the one
      // the GM seat's suite gives its dragon (test-enforce-gm-seat.mjs).
      const stats = JSON.parse(getDatabase().prepare("SELECT stat_json FROM encounter_enemies WHERE id = ?").get(sphinx.id).stat_json);
      stats.traits = [
        ...(stats.traits ?? []),
        "Lair action: Magma erupts from a point on the ground. Each creature in the geyser's area must make a DC 15 Dexterity saving throw, taking 21 (6d6) fire damage on a failed save, or half as much damage on a successful one.",
        "Lair action: The ground shakes; each creature makes a DC 15 Dex save or falls prone.",
      ];
      getDatabase().prepare("UPDATE encounter_enemies SET stat_json = ? WHERE id = ?").run(JSON.stringify(stats), sphinx.id);
      const round = Math.max(2, encounterRows.getActiveEncounter(table.id).round);
      turnOf(table, kara.id, { round, legendary: { lair: true, lairDue: round, lairUsedRound: 0 } });
      at.sphinx = { id: table.id, kara: { id: kara.id, name: kara.name }, sphinx: { id: sphinx.id, name: sphinx.displayName } };
    }
    // ---- 7: a hero the other side dominates, on his turn ----
    {
      const table = tableFor(`Dominated Turn Table (${viewport})`, world.owner, player);
      const bran = sheets.createSheet(table.id, player.id, 9, heroInput({ name: "Bran Holt", class: "fighter", level: 9, maxHp: 80, equipment: [{ name: "Longsword", qty: 1, equipped: true }] }));
      const sela = sheets.createSheet(table.id, player.id, 9, heroInput({ name: "Sela Morrow", class: "cleric", level: 9, maxHp: 60 }));
      const { rows, place } = await fightAt(table, world.owner, [{ monster: "mage", count: 1 }]);
      const mage = named(rows, "mage");
      [[sela.id, -2, 0], [bran.id, 0, 0], [mage.id, 3, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      sheets.patchSheet(bran.id, { conditions: ["charmed"], conditionMeta: { charmed: { spell: "Dominate Person", source: mage.id } } });
      turnOf(table, bran.id);
      at.dominated = { id: table.id, bran: { id: bran.id, name: bran.name }, sela: { id: sela.id, name: sela.name }, mage: { id: mage.id, name: mage.displayName } };
    }
    // ---- 8: a steered table, the AI playing the goblins ----
    {
      const table = tableFor(`Steered Table (${viewport})`, world.owner, player);
      campaigns.setDmMode(table.id, "steered", world.owner.id);
      const tess = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Tess Rowan", class: "fighter", level: 5, maxHp: 44 }));
      const { rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", count: 1 }]);
      place(tess.id, -2, 0);
      place(named(rows, "goblin").id, 2, 0);
      turnOf(table, tess.id);
      at.steered = { id: table.id, tess: { id: tess.id, name: tess.name } };
    }
    // ---- 9: a fight for the event log's revert ----
    {
      const table = tableFor(`Revert Fight Table (${viewport})`, world.owner, player);
      const orla = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Orla Fenn", class: "fighter", level: 5, maxHp: 44 }));
      const { rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", count: 1 }]);
      const goblin = named(rows, "goblin");
      place(orla.id, -2, 0);
      place(goblin.id, 2, 0);
      turnOf(table, orla.id);
      at.revert = { id: table.id, orla: { id: orla.id, name: orla.name }, goblin: goblin.id };
    }
    // ---- 11: a blow that drops a hero (#777): Necrotic Husk's card, open
    // to her at 0, beside the lead's other hero whose turn it is ----
    {
      const table = tableFor(`Fall Table (${viewport})`, player, world.owner, { multiCharacter: "all_active" });
      const corin = sheets.createSheet(table.id, world.owner.id, 10, heroInput({
        name: "Corin Ashe", class: "fighter", level: 10, maxHp: 60, equipment: [{ name: "Longsword", qty: 1, equipped: true }],
      }));
      const mara = sheets.createSheet(table.id, world.owner.id, 10, heroInput({ name: "Mara Thorn", class: "warlock", subclass: "The Undead", level: 10, maxHp: 40 }));
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 1 }]);
      const goblin = named(rows, "goblin", 0);
      [[corin.id, -2, 0], [mara.id, 0, 0], [goblin.id, 1, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      sheets.patchSheet(mara.id, { currentHp: 1 });
      turnOf(table, goblin.id, { legendary: { due: [goblin.id] } });
      await pass(table, [[goblin.id, mara.id, [15, 3]]]);
      if (sheets.getSheetById(mara.id).currentHp !== 0) {
        throw new Error("the Fall Table's goblin did not drop Mara");
      }
      turnOf(table, corin.id);
      at.fall = { id: table.id, corin: { id: corin.id, name: corin.name }, mara: { id: mara.id, name: mara.name } };
    }
    // ---- 13: a blow Shield does not turn (225-shield-lands-anyway): a 20
    // against a wizard's AC of 12 ----
    {
      const table = tableFor(`Past the Shield Table (${viewport})`, player, world.owner);
      const isolde = sheets.createSheet(table.id, world.owner.id, 5, heroInput({
        name: "Isolde Wren", class: "wizard", level: 5, maxHp: 40, abilities: { int: 16 },
        spellcasting: { ability: "int", slots: { 1: { max: 4, used: 0 } }, prepared: ["Shield"], known: [], cantrips: [] },
      }));
      sheets.patchSheet(isolde.id, { ac: 12, acOverride: true });
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 1 }]);
      const goblin = named(rows, "goblin", 0);
      place(isolde.id, 0, 0);
      place(goblin.id, 1, 0);
      turnOf(table, goblin.id, { legendary: { due: [goblin.id] } });
      await pass(table, [[goblin.id, isolde.id, [16, 3]]]);
      if (sheets.getSheetById(isolde.id).currentHp >= 40) {
        throw new Error("the goblin did not hit Isolde");
      }
      turnOf(table, goblin.id);
      at.pastShield = { id: table.id, isolde: { id: isolde.id, name: isolde.name } };
    }
    // ---- 10: a paladin's reaction for an ally hit, inside its reach and out ----
    // Glorious Defense covers a creature within 10 feet: Bran stands beside
    // Sela, Tam 25 feet off, and a goblin's hit is open on each.
    {
      const table = tableFor(`Paladin Reactions Table (${viewport})`, player, world.owner);
      const sela = sheets.createSheet(table.id, world.owner.id, 15, heroInput({
        name: "Sela Brightvow", class: "paladin", subclass: "Oath of Glory", level: 15, maxHp: 120, abilities: { str: 16, cha: 16 },
      }));
      const ally = (name) => {
        const bot = createCompanionUser(name);
        const sheet = sheets.createSheet(table.id, bot.id, 5, heroInput({ name, class: "fighter", level: 5, maxHp: 44 }));
        sheets.markSheetAsCompanion(sheet.id, "party", "Steady, and slow to speak.");
        return sheet;
      };
      const [near, far] = [ally("Bran Holt"), ally("Tam Reed")];
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 2 }]);
      const [g1, g2] = [named(rows, "goblin", 0), named(rows, "goblin", 1)];
      [[sela.id, 0, 0], [near.id, 1, 0], [g1.id, 2, 0], [far.id, -5, 0], [g2.id, -6, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, g1.id, { legendary: { due: [g1.id, g2.id] } });
      await pass(table, [[g1.id, near.id, [15, 3]], [g2.id, far.id, [15, 3]]]);
      turnOf(table, sela.id);
      at.paladin = { id: table.id, sela: { id: sela.id, name: sela.name }, near: { id: near.id, name: near.name }, far: { id: far.id, name: far.name } };
    }
    // ---- 11: Shadow Martyr answers an ally's hit, not the fighter's own ----
    {
      const table = tableFor(`Echo Reactions Table (${viewport})`, player, world.owner);
      const knight = sheets.createSheet(table.id, world.owner.id, 15, heroInput({
        name: "Vesna Greymark", class: "fighter", subclass: "Echo Knight", level: 15, maxHp: 120, abilities: { str: 16, con: 14 },
      }));
      // Her echo is out, as Manifest Echo leaves it: Shadow Martyr sends the
      // echo into a hit only while one is (authored-effects-data-b.ts ECHO_OUT).
      sheets.patchSheet(knight.id, { conditions: ["echo manifested"] });
      const bot = createCompanionUser("Odo Fenn");
      const ally = sheets.createSheet(table.id, bot.id, 5, heroInput({ name: "Odo Fenn", class: "fighter", level: 5, maxHp: 44 }));
      sheets.markSheetAsCompanion(ally.id, "party", "Steady, and slow to speak.");
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 2 }]);
      const [g1, g2] = [named(rows, "goblin", 0), named(rows, "goblin", 1)];
      [[knight.id, 0, 0], [g1.id, 1, 0], [ally.id, -2, 0], [g2.id, -3, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, g1.id, { legendary: { due: [g1.id, g2.id] } });
      await pass(table, [[g1.id, knight.id, [15, 3]], [g2.id, ally.id, [15, 3]]]);
      turnOf(table, knight.id);
      at.echo = { id: table.id, knight: { id: knight.id, name: knight.name }, ally: { id: ally.id, name: ally.name } };
    }
    // ---- 12: Reflexive Resistance answers the ranger's hit, not an ally's ----
    {
      const table = tableFor(`Drake Reactions Table (${viewport})`, player, world.owner);
      const ranger = sheets.createSheet(table.id, world.owner.id, 15, heroInput({
        name: "Ilse Marrow", class: "ranger", subclass: "Drakewarden", level: 15, maxHp: 120, abilities: { dex: 16, wis: 14 },
      }));
      const bot = createCompanionUser("Pell Arden");
      const ally = sheets.createSheet(table.id, bot.id, 5, heroInput({ name: "Pell Arden", class: "fighter", level: 5, maxHp: 44 }));
      sheets.markSheetAsCompanion(ally.id, "party", "Steady, and slow to speak.");
      const bonded = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, { name: "summon_pet", args: { characterId: ranger.id, kind: "drake", form: "drake", essence: "fire" } });
      if (!bonded.ok) {
        throw new Error(`the drake did not come: ${bonded.error}`);
      }
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 2 }]);
      const [g1, g2] = [named(rows, "goblin", 0), named(rows, "goblin", 1)];
      // The feature asks for the drake within 30 feet.
      [[ranger.id, 0, 0], [g1.id, 1, 0], [ally.id, -2, 0], [g2.id, -3, 0], [petRef(ranger.id, sheets.getSheetById(ranger.id).pets[0].name), 0, 2]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, g1.id, { legendary: { due: [g1.id, g2.id] } });
      await pass(table, [[g1.id, ranger.id, [15, 3]], [g2.id, ally.id, [15, 3]]]);
      turnOf(table, ranger.id);
      at.drake = { id: table.id, ranger: { id: ranger.id, name: ranger.name }, ally: { id: ally.id, name: ally.name } };
    }
    // ---- 13: Runic Shield for an ally hit, inside its reach and out ----
    // It covers a creature within 60 feet: Bran stands beside Runa, Tam 65 feet
    // off, and a goblin's hit is open on each.
    {
      const table = tableFor(`Runic Shield Table (${viewport})`, player, world.owner);
      const runa = sheets.createSheet(table.id, world.owner.id, 7, heroInput({
        name: "Runa Stonehand", class: "fighter", subclass: "Rune Knight", level: 7, maxHp: 70,
      }));
      const ally = (name) => {
        const bot = createCompanionUser(name);
        const sheet = sheets.createSheet(table.id, bot.id, 5, heroInput({ name, class: "fighter", level: 5, maxHp: 44 }));
        sheets.markSheetAsCompanion(sheet.id, "party", "Steady, and slow to speak.");
        return sheet;
      };
      const [near, far] = [ally("Bran Holt"), ally("Tam Reed")];
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 2 }]);
      const [g1, g2] = [named(rows, "goblin", 0), named(rows, "goblin", 1)];
      [[runa.id, 0, 0], [near.id, 1, 0], [g1.id, 2, 0], [far.id, -13, 0], [g2.id, -14, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, g1.id, { legendary: { due: [g1.id, g2.id] } });
      await pass(table, [[g1.id, near.id, [15, 3]], [g2.id, far.id, [15, 3]]]);
      turnOf(table, runa.id);
      at.runic = { id: table.id, runa: { id: runa.id, name: runa.name }, near: { id: near.id, name: near.name }, far: { id: far.id, name: far.name } };
    }
    // ---- 14: the same reaction played from the GM's own seat, which the engine
    // resolves as it is played (the actions route's direct card calls) ----
    {
      const table = tableFor(`Runic Shield GM Table (${viewport})`, world.owner, player);
      const runa = sheets.createSheet(table.id, world.owner.id, 7, heroInput({
        name: "Runa Stonehand", class: "fighter", subclass: "Rune Knight", level: 7, maxHp: 70,
      }));
      const bot = createCompanionUser("Bran Holt");
      const near = sheets.createSheet(table.id, bot.id, 5, heroInput({ name: "Bran Holt", class: "fighter", level: 5, maxHp: 44 }));
      sheets.markSheetAsCompanion(near.id, "party", "Steady, and slow to speak.");
      const { rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", count: 1 }]);
      const goblin = named(rows, "goblin", 0);
      [[runa.id, 0, 0], [near.id, 1, 0], [goblin.id, 2, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, goblin.id, { legendary: { due: [goblin.id] } });
      await pass(table, [[goblin.id, near.id, [15, 3]]]);
      turnOf(table, runa.id);
      at.runicGm = { id: table.id, runa: { id: runa.id, name: runa.name }, near: { id: near.id, name: near.name } };
    }
    // ---- 14b: Chronal Shift for a hit by a goblin within 30 feet of the
    // wizard: Bran stands beside Ilse, Tam 35 feet off with his goblin 40 feet
    // off, and a goblin's hit is open on each of the three ----
    {
      const table = tableFor(`Chronal Shift Table (${viewport})`, player, world.owner);
      const ilse = sheets.createSheet(table.id, world.owner.id, 2, heroInput({
        name: "Ilse Marrow", class: "wizard", subclass: "Chronurgy Magic", level: 2, maxHp: 30,
      }));
      const ally = (name) => {
        const bot = createCompanionUser(name);
        const sheet = sheets.createSheet(table.id, bot.id, 5, heroInput({ name, class: "fighter", level: 5, maxHp: 44 }));
        sheets.markSheetAsCompanion(sheet.id, "party", "Steady, and slow to speak.");
        return sheet;
      };
      const [near, far] = [ally("Bran Holt"), ally("Tam Reed")];
      const { rows, place } = await fightAt(table, player, [{ monster: "goblin", count: 3 }]);
      const [g1, g2, g3] = [named(rows, "goblin", 0), named(rows, "goblin", 1), named(rows, "goblin", 2)];
      [[ilse.id, 0, 0], [near.id, 1, 0], [g1.id, 2, 0], [g3.id, 0, 1], [far.id, -7, 0], [g2.id, -8, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, g1.id, { legendary: { due: [g1.id, g2.id, g3.id] } });
      await pass(table, [[g1.id, near.id, [15, 3]], [g2.id, far.id, [15, 3]], [g3.id, ilse.id, [15, 3]]]);
      turnOf(table, ilse.id);
      at.chronal = { id: table.id, ilse: { id: ilse.id, name: ilse.name }, near: { id: near.id, name: near.name }, far: { id: far.id, name: far.name } };
    }
    // ---- 15: Misdirection from the GM's own seat, which the engine resolves as
    // it is played: a goblin's arrow from 15 feet hits Vex, another goblin stands
    // beside them in its line (the cover Misdirection needs), and a third 25 feet
    // off ----
    {
      const table = tableFor(`Misdirection Table (${viewport})`, world.owner, player);
      const vex = sheets.createSheet(table.id, world.owner.id, 13, heroInput({
        name: "Vex Marlowe", class: "rogue", subclass: "Mastermind", level: 13, maxHp: 80,
      }));
      const { rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", count: 3 }]);
      const [striker, beside, far] = [named(rows, "goblin", 0), named(rows, "goblin", 1), named(rows, "goblin", 2)];
      [[vex.id, 0, 0], [striker.id, 3, 0], [beside.id, 1, 0], [far.id, 0, 5]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, striker.id, { legendary: { due: [striker.id] } });
      await pass(table, [[striker.id, vex.id, [15, 3], "Shortbow"]]);
      turnOf(table, vex.id);
      at.misdirection = { id: table.id, vex: { id: vex.id, name: vex.name }, striker: striker.id, beside: beside.id, far: far.id };
    }
    // ---- 16: the same card for a hero off their turn: the lead plays Vex and
    // Brom, it is Brom's turn, and the board measures from Brom. A goblin's arrow
    // hits Vex, another stands beside Vex in its line, and the third beside Brom,
    // 50 feet from Vex ----
    {
      const table = tableFor(`Misdirection Off Turn Table (${viewport})`, world.owner, player, { multiCharacter: "all_active" });
      const vex = sheets.createSheet(table.id, world.owner.id, 13, heroInput({
        name: "Vex Marlowe", class: "rogue", subclass: "Mastermind", level: 13, maxHp: 80,
      }));
      const brom = sheets.createSheet(table.id, world.owner.id, 13, heroInput({ name: "Brom Ashe", class: "fighter", level: 13, maxHp: 90 }));
      const { rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", count: 3 }]);
      const [striker, beside, byBrom] = [named(rows, "goblin", 0), named(rows, "goblin", 1), named(rows, "goblin", 2)];
      [[vex.id, 0, 0], [striker.id, 3, 0], [beside.id, 1, 0], [brom.id, 10, 0], [byBrom.id, 11, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
      turnOf(table, striker.id, { legendary: { due: [striker.id] } });
      await pass(table, [[striker.id, vex.id, [15, 3], "Shortbow"]]);
      turnOf(table, brom.id);
      at.misdirectionOff = { id: table.id, vex: { id: vex.id, name: vex.name }, striker: striker.id, beside: beside.id, byBrom: byBrom.id };
    }
    bench2[viewport] = at;
  }
  // large-mount-space (146): a character on a Large warhorse fills the
  // horse's four squares (issue 1055); her squire on foot stands in one.
  {
    const table = tableFor("Mounted Table", world.owner, player);
    const ilse = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Ilse Varn", class: "fighter", level: 5, maxHp: 44 }));
    const tobin = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Tobin Hale", class: "rogue", level: 5, maxHp: 30 }));
    const { board, rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", count: 1 }]);
    [[ilse.id, -3, -1], [tobin.id, -3, 2], [named(rows, "goblin").id, 3, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
    const up = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, { name: "mount_up", args: { characterId: ilse.id, mount: "Warhorse" } });
    if (!up.ok) {
      throw new Error(`Ilse did not mount: ${up.error}`);
    }
    turnOf(table, ilse.id);
    bench2.mounted = { id: table.id, tokens: 3, rider: maps.getTokenByRef(board.id, ilse.id).id, onFoot: maps.getTokenByRef(board.id, tobin.id).id };
  }
  // mount-card (147): a paladin on foot beside the warhorse Find Steed
  // made, on her own turn: the Hand deals Mount, and playing it puts her up,
  // so each viewport has a table of its own.
  bench2.mountCard = {};
  for (const viewport of ["desktop", "phone"]) {
    const { caster } = await import("../lib/enforce-spell-kit.mjs");
    const table = tableFor(`Mount Card Table (${viewport})`, world.owner, player);
    const maren = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Maren Holt", maxHp: 44, ...caster("paladin", "cha", ["Find Steed"], [], 5, { speed: 30 }) }));
    const cast = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: world.owner.id }, { name: "cast_buff", args: { characterId: maren.id, spell: "Find Steed", level: 2, variant: "warhorse" } });
    if (!cast.ok) {
      throw new Error(`Maren's steed did not come: ${cast.error}`);
    }
    const steed = sheets.listSheets(table.id).find((sheet) => sheet.summon?.casterId === maren.id);
    const { board, rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", count: 1 }]);
    [[maren.id, -2, 0], [steed.id, -1, 0], [named(rows, "goblin").id, 5, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
    turnOf(table, maren.id);
    bench2.mountCard[viewport] = { id: table.id, rider: maps.getTokenByRef(board.id, maren.id).id, steed: { id: steed.id, name: steed.name } };
  }
  // find-leader (184): a fighter on her own turn at a table the player runs,
  // facing three bandits and the captain who leads them and looks like one
  // of them (issue 1501, step 5). The Hand deals Study, and playing it marks
  // the captain, so each viewport has a table of its own.
  bench2.findLeader = {};
  for (const viewport of ["desktop", "phone"]) {
    const table = tableFor(`Find the Leader Table (${viewport})`, player, world.owner);
    const sera = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Sera Quill", class: "fighter", level: 5, maxHp: 44, abilities: { wis: 20 } }));
    // Insight +11: the study's DC 10 cannot be missed, so the scenario needs
    // no set die (only a test fight's table may script one).
    sheets.patchSheet(sera.id, { proficiencies: { ...sera.proficiencies, skills: [...new Set([...sera.proficiencies.skills, "insight"])], expertise: ["insight"] } });
    const { rows, place } = await fightAt(table, player, [{ monster: "bandit", count: 3 }, { monster: "bandit-captain", count: 1 }]);
    const captain = named(rows, "bandit-captain");
    [[sera.id, -3, 0], [named(rows, "bandit", 0).id, 2, -1], [named(rows, "bandit", 1).id, 2, 1], [named(rows, "bandit", 2).id, 3, 0], [captain.id, 4, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
    turnOf(table, sera.id);
    bench2.findLeader[viewport] = { id: table.id, hero: sera.id, captain: { id: captain.id, name: captain.displayName } };
  }
  // autofail-line (153): a human on an unlit board, asked by the AI GM for a
  // Perception check by sight, fails it with no dice, and the engine's own
  // line says so where the card would have been. One table per viewport.
  bench2.autofail = {};
  for (const viewport of ["desktop", "phone"]) {
    const table = tableFor(`Dark Peek Table (${viewport})`, world.owner, player);
    const wren = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Wren Ashby", class: "fighter", race: "human", level: 5, maxHp: 44 }));
    const { board, rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", count: 1 }]);
    [[wren.id, -2, 0], [named(rows, "goblin").id, 5, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
    maps.setBattleMapOutdoors(board.id, false);
    getDatabase().prepare(`UPDATE battle_maps SET ambient = 'dark', lights_json = '[]', zones_json = '[]' WHERE id = ?`).run(board.id);
    for (const token of maps.listTokens(board.id)) {
      maps.setTokenLight(token.id, 0);
    }
    const { clearLitTilesCache } = await import("../../src/lib/battlemap/lit-cache.ts");
    clearLitTilesCache();
    turnOf(table, wren.id);
    const turn = createDmTurn(table.id, [], "ai");
    const peek = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "ai", turnId: turn.id }, { name: "request_roll", args: { characterId: wren.id, kind: "skill_check", skill: "perception", by: "sight", difficulty: "moderate", reason: "the chamber past the gap" } });
    if (!peek.ok || !(peek.result?.autoFailed ?? peek.autoFailed)) {
      throw new Error(`Wren's look in the dark did not fail outright: ${JSON.stringify(peek).slice(0, 300)}`);
    }
    // The storyteller's failure for the dark, with no light named for what is
    // looked at, waits for the end of its turn (invoke-roll.ts holdAutoFail):
    // the same check may come again and roll. This turn ends here, standing
    // by it, and the line is told as a turn's end tells it.
    const { postHeldAutoFails } = await import("../../src/lib/dm/invoke-roll.ts");
    if (postHeldAutoFails(turn.id) !== 1) {
      throw new Error("Wren's failure in the dark was not told as her turn ended");
    }
    bench2.autofail[viewport] = { id: table.id, name: wren.name };
  }
  // act-milestone-line (190): an act has just ended at a table the AI
  // narrates, and its end brought both heroes the experience for a level
  // (src/lib/dm/story-xp.ts). The table reads so under the act's close, as
  // arc.ts announceActs tells it. One table per viewport.
  bench2.actMilestone = {};
  for (const viewport of ["desktop", "phone"]) {
    const table = tableFor(`Act's End Table (${viewport})`, world.owner, player, { dmMode: "ai" });
    const grusha = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Grusha Ashtusk", class: "barbarian", level: 5, maxHp: 55 }));
    const pip = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Pip Tansy", class: "rogue", level: 5, maxHp: 33 }));
    const { awardActMilestone } = await import("../../src/lib/dm/story-xp.ts");
    const line = awardActMilestone(table.id, 1, 1);
    if (!line || ![grusha, pip].every((hero) => sheets.getSheetById(hero.id).xp >= 14_000)) {
      throw new Error(`the act's end did not bring both heroes to level 6: ${line}`);
    }
    for (const content of ['Act I, "What the Water Remembered", comes to a close. You traced the drowned bell to the undercroft below the ferry house, and came back up with its name.', line]) {
      messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "system", glyph: "cue-bell", content });
    }
    bench2.actMilestone[viewport] = { id: table.id, line };
  }
  // prologue (204): a table that has just begun, as setup, the prologue
  // (src/lib/dm/prologue.ts) and the opening scene leave its log.
  bench2.prologue = {};
  for (const viewport of ["desktop", "phone"]) {
    const { PROLOGUE_GLYPH } = await import("../../src/lib/dm/ooc-question.ts");
    const table = tableFor(`Prologue Table (${viewport})`, world.owner, player, { dmMode: "ai" });
    sheets.createSheet(table.id, world.owner.id, 1, heroInput({ name: "Brannoc", class: "fighter", level: 1, maxHp: 12 }));
    sheets.createSheet(table.id, player.id, 1, heroInput({ name: "Pella", class: "rogue", level: 1, maxHp: 9 }));
    const told = [
      "Aldermere lives by the river. Barges bring grain down from the hill farms, and everybody sets their day by the bell at the ferry house. Nine days ago the bell went silent, and since that morning the fog has not lifted.",
      "Brannoc is broad and grey at the temples, with a burn scar over the left hand. People say he soldiered in the north. Pella came down the river with one bag, and the ferryman says she counted the exits before she sat.",
      "The reeve has asked for two people who are not afraid of the fog. The ferry house stands at the end of the quay, its door open, its rope hanging without a bell.",
    ].join("\n\n");
    const scene = "The reeve is waiting under the bare bell rope, hat in hand, and she looks at the two of you as if you were late.\n\n**GM:** Brannoc, Pella, what do you do?";
    for (const line of [{ authorType: "system", glyph: "cue-bell", content: "The party is assembled and the adventure begins." }, { authorType: "dm", glyph: PROLOGUE_GLYPH, content: told }, { authorType: "dm", content: scene }]) {
      messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), ...line });
    }
    bench2.prologue[viewport] = { id: table.id };
  }
  // hand-share (140): the turn of a companion the lead commands, on the
  // lead's own board. On a short board the turn's heading gives way, and the
  // plate still has to say whose stats it shows.
  {
    const table = tableFor("Orders Table", world.owner, player, { companions: "full" });
    const kell = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Kell Brand", class: "fighter", level: 5, maxHp: 44 }));
    const bot = createCompanionUser("Pip Quickfoot");
    const pip = sheets.createSheet(table.id, bot.id, 5, heroInput({ name: "Pip Quickfoot", class: "rogue", level: 5, maxHp: 30, abilities: { dex: 16 } }));
    sheets.markSheetAsCompanion(pip.id, "party", "Quick, cheerful, and never far from a joke.");
    sheets.setCompanionCommander(pip.id, world.owner.id);
    const { rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", count: 1 }]);
    [[kell.id, -2, 0], [pip.id, 0, 0], [named(rows, "goblin").id, 4, 0]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
    turnOf(table, pip.id);
    bench2.orders = { id: table.id, pip: { id: pip.id, name: pip.name } };
  }
  // enemy-riders (145): a goblin on a Large warhorse and a goblin on a wolf
  // (issue 1055). Each pair is one token, the rider's, in its mount's space.
  {
    const table = tableFor("Riders Table", world.owner, player);
    const mara = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Mara Voss", class: "fighter", level: 5, maxHp: 44 }));
    const { rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", mount: "warhorse" }, { monster: "goblin", mount: "wolf" }]);
    const on = (slug) => rows.find((enemy) => rows.find((mount) => mount.id === enemy.ridesEnemyId)?.slug === slug) ?? (() => { throw new Error(`no rider on a ${slug}`); })();
    [[mara.id, -3, 0], [on("warhorse").id, 1, -2], [on("wolf").id, 1, 2]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
    turnOf(table, mara.id);
    bench2.riders = { id: table.id, tokens: 3 };
  }
  // controlled-enemy-mount (148): a goblin on a warhorse it steers beside a
  // goblin on a wolf that acts as it wishes (issue 1055, ruling 2). The
  // steered warhorse has no place in the order; the wolf keeps its own.
  {
    const table = tableFor("Steered Mount Table", world.owner, player);
    const mara = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Mara Voss", class: "fighter", level: 5, maxHp: 44 }));
    const { rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", mount: "warhorse", controlled: true }, { monster: "goblin", mount: "wolf" }]);
    const on = (slug) => rows.find((enemy) => rows.find((mount) => mount.id === enemy.ridesEnemyId)?.slug === slug) ?? (() => { throw new Error(`no rider on a ${slug}`); })();
    const steered = rows.find((enemy) => enemy.ledBy) ?? (() => { throw new Error("no mount in the fight is steered by its rider"); })();
    [[mara.id, -3, 0], [on("warhorse").id, 1, -2], [on("wolf").id, 1, 2]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
    turnOf(table, mara.id);
    bench2.steered = { id: table.id, tokens: 3, steered: steered.displayName, free: named(rows, "wolf").displayName, turns: 4 };
  }
  // enemy-midfight-mounting (149): a goblin and a wolf on foot side by side,
  // and a goblin beside a Large warhorse, on the first goblin's turn (issue
  // 1091). The scenario's GM puts them in the saddle and takes one down again,
  // so each viewport has a table of its own.
  bench2.saddle = {};
  for (const viewport of ["desktop", "phone"]) {
    const table = tableFor(`Saddle Table (${viewport})`, world.owner, player);
    const mara = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Mara Voss", class: "fighter", level: 5, maxHp: 44 }));
    const { rows, place } = await fightAt(table, world.owner, [{ monster: "goblin", name: "Goblin Scout" }, { monster: "wolf" }, { monster: "goblin", name: "Goblin Lancer" }, { monster: "warhorse" }]);
    const called = (name) => rows.find((enemy) => enemy.displayName === name) ?? (() => { throw new Error(`no ${name} in the fight`); })();
    const [scout, wolf, lancer, horse] = [called("Goblin Scout"), named(rows, "wolf"), called("Goblin Lancer"), named(rows, "warhorse")];
    [[mara.id, -4, 0], [scout.id, 1, -2], [wolf.id, 2, -2], [lancer.id, 1, 2], [horse.id, 2, 1]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
    // The scout's turn, with the lancer's and the warhorse's still to come:
    // the console mounts the lancer off its turn, free and uncharged.
    const fight = encounterRows.getActiveEncounter(table.id);
    const seat = (id) => fight.order.find((entry) => (entry.characterId ?? entry.enemyId) === id);
    encounterRows.saveEncounter({ ...fight, order: [mara.id, scout.id, wolf.id, lancer.id, horse.id].map(seat) });
    turnOf(table, scout.id);
    const pick = (enemy) => ({ id: enemy.id, name: enemy.displayName });
    bench2.saddle[viewport] = { id: table.id, scout: pick(scout), wolf: pick(wolf), lancer: pick(lancer), horse: pick(horse) };
  }
  // mounted-pair-plate (152): a table the player runs, the lead a player at
  // it, so the plate is read as the party reads it. A goblin on a wolf, the
  // goblin unhurt and the wolf at a third of its hit points and prone; a
  // goblin on a Large warhorse with five conditions between the two; the
  // lead's fighter on a warhorse on record; a paladin on the warhorse Find
  // Steed made, hurt and poisoned. The lead's turn.
  bench2.pairPlate = {};
  for (const viewport of ["desktop", "phone"]) {
    const { caster } = await import("../lib/enforce-spell-kit.mjs");
    const table = tableFor(`Pair Plate Table (${viewport})`, player, world.owner);
    const mara = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Mara Voss", class: "fighter", level: 5, maxHp: 44 }));
    const maren = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Maren Holt", maxHp: 44, ...caster("paladin", "cha", ["Find Steed"], [], 5, { speed: 30 }) }));
    const cast = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, { name: "cast_buff", args: { characterId: maren.id, spell: "Find Steed", level: 2, variant: "warhorse" } });
    if (!cast.ok) {
      throw new Error(`Maren's steed did not come: ${cast.error}`);
    }
    const steed = sheets.listSheets(table.id).find((sheet) => sheet.summon?.casterId === maren.id);
    const { rows, place } = await fightAt(table, player, [{ monster: "goblin", mount: "wolf" }, { monster: "goblin", mount: "warhorse" }]);
    const pairOn = (slug) => {
      const mount = named(rows, slug);
      const rider = rows.find((enemy) => enemy.ridesEnemyId === mount.id) ?? (() => { throw new Error(`no rider on a ${slug}`); })();
      return { rider: { id: rider.id, name: rider.displayName }, mount: { id: mount.id, name: mount.displayName } };
    };
    const [wolf, horse] = [pairOn("wolf"), pairOn("warhorse")];
    [[mara.id, -5, -2], [maren.id, -5, 2], [steed.id, -4, 2], [wolf.rider.id, 0, -1], [horse.rider.id, 2, 2]].forEach(([refId, dx, dy]) => place(refId, dx, dy));
    for (const [rider, mountName] of [[mara, "Warhorse"], [maren, steed.name]]) {
      turnOf(table, rider.id);
      const up = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, { name: "mount_up", args: { characterId: rider.id, mount: mountName } });
      if (!up.ok) {
        throw new Error(`${rider.name} did not mount: ${up.error}`);
      }
    }
    const setFoe = (id, hp, conditions) => getDatabase().prepare("UPDATE encounter_enemies SET max_hp = 60, current_hp = ?, conditions_json = ? WHERE id = ?").run(hp, JSON.stringify(conditions), id);
    setFoe(wolf.rider.id, 60, []);
    setFoe(wolf.mount.id, 20, ["prone"]);
    setFoe(horse.rider.id, 40, ["frightened", "poisoned"]);
    setFoe(horse.mount.id, 10, ["restrained", "blinded", "deafened"]);
    sheets.patchSheet(steed.id, { currentHp: Math.max(1, Math.floor(steed.maxHp / 3)), conditions: ["poisoned"] });
    turnOf(table, mara.id);
    bench2.pairPlate[viewport] = { id: table.id, wolf, horse, mara: mara.name, mount: "Warhorse", maren: maren.name, steed: steed.name };
  }
}

// The character creator audit's screens (cc1113, 138-creator-*): what a
// player meets on the sheet and in the level-up once the builder has made
// them. None of these levels is taken by a scenario, so every viewport
// opens the same tables.
//   - Hoot, an owlfolk Metallurgist mechanist of 11th level who picked
//     Small, with a personality and the owlfolk's language of choice not
//     yet named: in the library, from the Tal'Dorei Crime Syndicate Member
//     background, the page shows the size, the conditional Athletics, the
//     pack background's feature chip and the Personality lines; at the
//     table, as an acolyte, the sheet shows the same and owes the languages.
//   - Morrow, a Fiend warlock of 10th level with 11th earned: the level-up's
//     spell step asks for the 6th-level Mystic Arcanum.
//   - Brisk, a fighter of 4th level holding Fighting Initiate with no style
//     named yet, and 5th earned: the class step offers bard with its musical
//     instrument, and the fighter's own step asks for the feat's style.
const creatorAudit = {};
{
  const hoot = (overrides = {}) =>
    heroInput({
      name: "Hoot Ashfeather",
      race: "owlfolk",
      class: "mechanist",
      subclass: "Metallurgist",
      background: "crime-syndicate-member",
      level: 11,
      abilities: { str: 16, dex: 12, con: 14, int: 16, wis: 10, cha: 10 },
      // Common and the background's Thieves' Cant; the owlfolk's own
      // language of choice is not named yet.
      proficiencies: {
        saves: [], skills: ["deception", "sleight_of_hand"], expertise: [], languages: ["Common"],
        tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple"],
      },
      features: [
        { name: "Size (Small)", source: "race" },
        { name: "Juggernaut", source: "class", classId: "mechanist", level: 11 },
        { name: "A Favor In Turn", source: "background" },
      ],
      equipment: [{ name: "Chain Mail", qty: 1, equipped: true, transmuted: "Mystic Metal" }],
      persona: {
        trait: "I watch the exits before I watch the room.",
        ideal: "Loyalty. The syndicate kept me fed; I keep my word.",
        bond: "The brand on my wrist is a debt, and I pay my debts.",
        flaw: "",
      },
      ...overrides,
    });
  const sheetTable = campaigns.createCampaign(world.owner.id, {
    title: "Creator Sheet Table",
    description: "A workshop loft above the docks.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 11,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, genre: "high_fantasy" },
  });
  campaigns.setCampaignStatus(sheetTable.id, "active");
  // At the table Hoot is an acolyte, a background the server carries, so the
  // sheet owes the owlfolk's language and the acolyte's two (a content
  // pack's background owes nothing there: owed-languages.ts). The pack
  // background's feature chip is the library copy's.
  const hootSheet = sheets.createSheet(
    sheetTable.id,
    world.owner.id,
    11,
    hoot({
      background: "acolyte",
      features: [
        { name: "Size (Small)", source: "race" },
        { name: "Juggernaut", source: "class", classId: "mechanist", level: 11 },
        { name: "Shelter of the Faithful", source: "background" },
      ],
    }),
  );
  getDatabase().prepare(`UPDATE character_sheets SET xp = ? WHERE id = ?`).run(85000, hootSheet.id);
  messages.insertCampaignMessage({
    campaignId: sheetTable.id,
    seq: campaigns.allocateSeq(sheetTable.id),
    authorType: "dm",
    speech: [],
    content: "The loft smells of oil and feathers. Hoot's suit hangs ready on its frame.",
  });
  const hootCharacter = createCharacter(world.owner.id, 11, hoot());

  const arcanumTable = campaigns.createCampaign(world.owner.id, {
    title: "Arcanum Table",
    description: "A pact that asks for more.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 10,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, genre: "high_fantasy" },
  });
  campaigns.setCampaignStatus(arcanumTable.id, "active");
  const morrow = sheets.createSheet(
    arcanumTable.id,
    world.owner.id,
    10,
    heroInput({
      name: "Morrow Vane",
      class: "warlock",
      subclass: "The Fiend",
      level: 10,
      abilities: { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 18 },
      features: withAsiLedger([], 2),
      spellcasting: {
        ability: "cha",
        slots: {},
        known: ["Hex", "Armor of Agathys", "Misty Step", "Hold Person", "Counterspell", "Fly", "Banishment", "Dimension Door", "Hunger of Hadar", "Scorching Ray"],
        prepared: [],
        cantrips: ["Eldritch Blast", "Minor Illusion", "Mage Hand", "Prestidigitation"],
      },
    }),
  );
  getDatabase().prepare(`UPDATE character_sheets SET xp = ? WHERE id = ?`).run(85000, morrow.id);
  messages.insertCampaignMessage({
    campaignId: arcanumTable.id,
    seq: campaigns.allocateSeq(arcanumTable.id),
    authorType: "dm",
    speech: [],
    content: "The patron's voice is closer tonight. Morrow feels a new word settle behind the teeth.",
  });

  const initiateTable = campaigns.createCampaign(world.owner.id, {
    title: "Initiate Table",
    description: "A drill yard at dawn.",
    theme: "high-fantasy",
    maxPlayers: 6,
    startingLevel: 4,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, genre: "high_fantasy" },
  });
  campaigns.setCampaignStatus(initiateTable.id, "active");
  const brisk = sheets.createSheet(
    initiateTable.id,
    world.owner.id,
    4,
    heroInput({
      name: "Brisk Halloran",
      class: "fighter",
      subclass: "Champion",
      level: 4,
      abilities: { str: 16, dex: 13, con: 14, int: 10, wis: 10, cha: 13 },
      proficiencies: {
        saves: ["str", "con"], skills: ["athletics", "perception"], expertise: [], languages: ["Common"],
        tools: [], armor: ["light", "medium", "heavy", "shields"], weapons: ["simple", "martial"],
      },
      feats: ["Fighting Initiate"],
      // A pick is kept as a "choice" feature, which the regrant keeps.
      features: [{ name: "Fighting Style: Defense", source: "choice", classId: "fighter", level: 1 }],
    }),
  );
  getDatabase().prepare(`UPDATE character_sheets SET xp = ? WHERE id = ?`).run(6500, brisk.id);
  messages.insertCampaignMessage({
    campaignId: initiateTable.id,
    seq: campaigns.allocateSeq(initiateTable.id),
    authorType: "dm",
    speech: [],
    content: "The sergeant nods once. Brisk has earned the next lesson.",
  });

  Object.assign(creatorAudit, {
    sheetTableId: sheetTable.id,
    hootSheetId: hootSheet.id,
    hootCharacterId: hootCharacter.id,
    arcanumTableId: arcanumTable.id,
    initiateTableId: initiateTable.id,
  });
}

// The mirror canyon (docs/mirror-canyon-audit-2026-12-13.md): a human-GM
// table on a canyon with rims either side, a zig-zag of unseen platforms
// across the drop, unseen walls hanging in its air and a goblin standing on
// one platform mid-air. The Mirror Canyon has a polished cliff face and a
// still pool, so the party has found every platform the mirrors show; the
// Blind Canyon is the same ground with plain rock and water, so the party has
// found only the square the goblin stands on. The player runs both; the lead
// plays a fighter at the west rim (153-mirror-canyon-look).
const canyonTables = {};
{
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const canyonGround = (width, height, mirrors) => {
    const tiles = [...".".repeat(width * height)];
    const set = (x, y, ch) => {
      if (x > 0 && y > 0 && x < width - 1 && y < height - 1) tiles[y * width + x] = ch;
    };
    for (let x = 0; x < width; x += 1) {
      tiles[x] = "#";
      tiles[(height - 1) * width + x] = "#";
    }
    for (let y = 0; y < height; y += 1) {
      tiles[y * width] = "#";
      tiles[y * width + width - 1] = "#";
    }
    // The drop, with a ragged rim: the west rim juts out at the top, the east
    // one at the bottom.
    for (let y = 1; y < height - 1; y += 1) {
      const west = y <= 3 ? 6 : 5;
      const east = y >= height - 4 ? 13 : 14;
      for (let x = west; x <= east; x += 1) set(x, y, "_");
    }
    // A cliff face along the north side of the drop, and a pool on the west rim.
    for (let x = 7; x <= 12; x += 1) set(x, 1, mirrors ? "%" : "#");
    for (const [x, y] of [[2, 11], [3, 11], [2, 12], [3, 12]]) set(x, y, mirrors ? ":" : "~");
    // Rough ground on the rims.
    for (const [x, y] of [[1, 2], [2, 2], [17, 11], [18, 12], [16, 3]]) set(x, y, ",");
    // The way across, one hop at a time.
    for (const [x, y] of [[5, 7], [6, 8], [7, 7], [8, 6], [9, 7], [10, 8], [11, 7], [12, 6], [13, 7], [14, 7]]) set(x, y, "=");
    // Walls in the air: a flyer cutting across bumps into them.
    for (const [x, y] of [[9, 10], [9, 11], [10, 11], [11, 3], [12, 3]]) set(x, y, "*");
    return tiles.join("");
  };
  for (const viewport of ["desktop", "phone"]) {
    canyonTables[viewport] = {};
    for (const [key, title, mirrors] of [["mirror", "Mirror Canyon", true], ["blind", "Blind Canyon", false]]) {
      const table = campaigns.createCampaign(player.id, {
        title: `${title} (${viewport})`,
        description: "A canyon crossed on footing nobody can see.",
        theme: "high-fantasy",
        maxPlayers: 6,
        startingLevel: 5,
        difficulty: "normal",
        gameSettings: { ttsEnabled: false, dmMode: "human" },
      });
      const joined = campaigns.joinByInviteCode(world.owner.id, campaigns.getCampaignById(table.id).inviteCode);
      if ("error" in joined) throw new Error(`could not seat the lead at ${title}: ${joined.error}`);
      campaigns.setCampaignStatus(table.id, "active");
      const hero = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Kael Drummond", class: "fighter", level: 5, maxHp: 44, abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10 } }));
      const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, { name: "start_encounter", args: { enemies: [{ monster: "goblin", count: 2 }] } });
      if (!started.ok) throw new Error(`${title}'s start_encounter failed: ${started.error}`);
      await keepOpeningRolls(table.id);
      const encounter = encounterRows.getActiveEncounter(table.id);
      const board = maps.getBattleMapForEncounter(encounter.id);
      maps.setBattleMapTerrain(board.id, canyonGround(board.width, board.height, mirrors));
      getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}', lights_json = '[]', ambient = 'bright' WHERE id = ?").run(board.id);
      maps.setBattleMapDropFeet(board.id, 300);
      const [near, far] = encounterRows.listEnemies(encounter.id);
      maps.moveToken(maps.getTokenByRef(board.id, hero.id).id, 3, 7, 0);
      maps.moveToken(maps.getTokenByRef(board.id, near.id).id, 10, 8, 0);
      maps.moveToken(maps.getTokenByRef(board.id, far.id).id, 16, 7, 0);
      campaigns.setFloor(table.id, { mode: "open" });
      canyonTables[viewport][key] = { id: table.id, hero: hero.id, mapId: board.id, width: board.width, height: board.height };
    }
  }
}

// A hall whose ground moves (scenario 169-moving-parts), as an exploration
// scene each: the lead plays a fighter in the player's hall, and runs the
// other one for the player's fighter. The fighter stands beside the lever of a
// drawbridge over a moat, one step from a flipping floor nobody has found; the
// far side holds plates and a gate, a crumbling walk, a mimic and thin ice.
const partsTables = {};
{
  const { createPreparedMap } = await import("../../src/lib/db/prepared-maps.ts");
  const { openSceneOnPreparedMap } = await import("../../src/lib/dm/map-library.ts");
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { partFromPreset } = await import("../../src/lib/battlemap/moving-parts-presets.ts");
  const HALL = [
    "####################",
    "#..........~~......#",
    "#..........~~......#",
    "#..........~~......#",
    "#..........~~......#",
    "#..........~~......#",
    "#..........~~......#",
    "#..........~~...####",
    "#..........~~...#..#",
    "#..........~~...#..#",
    "#..........~~......#",
    "####################",
  ];
  const [width, height] = [HALL[0].length, HALL.length];
  const box = (x0, y0, x1, y1) => Array.from({ length: (x1 - x0 + 1) * (y1 - y0 + 1) }, (_, k) => ({ x: x0 + (k % (x1 - x0 + 1)), y: y0 + Math.floor(k / (x1 - x0 + 1)) }));
  const part = (preset, id, name, tiles, more = {}) => partFromPreset(preset, { id, name, tiles, ...more }, width, height);
  const hall = () => [
    part("lever", "drawbridge", "Drawbridge", box(11, 5, 12, 6), { pads: [{ x: 3, y: 4 }] }),
    part("flipping", "flip", "False floor", box(6, 5, 7, 6), { set: { spot: 30, leap: 25 } }),
    part("plates", "vault", "Vault gate", [{ x: 16, y: 8 }, { x: 16, y: 9 }], { pads: [{ x: 14, y: 8 }, { x: 14, y: 10 }] }),
    part("crumbling", "ledge", "Rotten boards", box(14, 1, 17, 6)),
    part("ice", "ice", "Thin ice", box(2, 9, 5, 10)),
    part("mimic", "chest", "Old chest", [{ x: 9, y: 2 }]),
  ];
  for (const viewport of ["desktop", "phone"]) {
    partsTables[viewport] = {};
    for (const [key, owner, guest, title] of [["player", player.id, world.owner.id, "Moving Hall"], ["gm", world.owner.id, player.id, "Moving Hall GM"]]) {
      const table = campaigns.createCampaign(owner, {
        title: `${title} (${viewport})`,
        description: "A hall whose floor cannot be trusted.",
        theme: "high-fantasy",
        maxPlayers: 6,
        startingLevel: 5,
        difficulty: "normal",
        gameSettings: { ttsEnabled: false, dmMode: "human" },
      });
      const joined = campaigns.joinByInviteCode(guest, campaigns.getCampaignById(table.id).inviteCode);
      if ("error" in joined) throw new Error(`could not seat the guest at ${title}: ${joined.error}`);
      campaigns.setCampaignStatus(table.id, "active");
      const hero = sheets.createSheet(table.id, guest, 5, heroInput({ name: "Kael Drummond", class: "fighter", level: 5, maxHp: 44, abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 10 } }));
      const prepared = createPreparedMap({ campaignId: table.id, name: "The moving hall", width, height, terrain: HALL.join(""), ambient: "bright", theme: "dungeon", seed: 7, movingParts: hall(), scene: { props: [{ x: 9, y: 2, name: "Old chest", kind: "prop", stamp: "chest" }] } });
      const opened = openSceneOnPreparedMap(campaigns.getCampaignById(table.id), prepared.id, "The moving hall");
      if ("error" in opened) throw new Error(`${title}'s scene did not open: ${opened.error}`);
      const board = maps.getBattleMapForEncounter(encounterRows.getActiveBoard(table.id).id);
      maps.placeToken(maps.getTokenByRef(board.id, hero.id).id, 4, 5);
      campaigns.setFloor(table.id, { mode: "open" });
      partsTables[viewport][key] = { id: table.id, hero: hero.id, width, height };
    }
  }
}

// The lead's sanctuary (scenario 168-sanctuary): a hound and a horse kept
// for them, written straight to the sanctuary so no table or campaign list
// another scenario reads changes.
const { settleResident, remember } = await import("../../src/lib/db/sanctuary.ts");
const sanctuaryHound = settleResident({ userId: world.owner.id, campaignId: world.campaignId, characterId: "sanctuary-seed", characterName: "Kell Brand", source: "pet", kind: "beast_companion", name: "Bramble", form: "mastiff" });
remember(sanctuaryHound, "fought", "seed-fight", "", world.campaignId);
remember(sanctuaryHound, "felled", "seed-fight:goblin", "Goblin", world.campaignId);
settleResident({ userId: world.owner.id, campaignId: world.campaignId, characterId: "sanctuary-seed", characterName: "Kell Brand", source: "mount", kind: "mount", name: "Juniper", form: "Riding horse" });

// The tables for the intent sentence (171-intent-sentence): a goblin in the
// open with Kara beside it, and the lead's Vex on their own turn, which is
// when the turn's pips hang down the board's right side. The player runs
// the table, so their seat is the one that reads the sentence off its turn.
const intentTables = {};
{
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(player.id, {
      title: `Thornfield (${viewport})`,
      description: "A goblin in a field of thorns.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, dmMode: "human" },
    });
    const friend = world.addUser(`thornfield-${viewport}`);
    for (const user of [world.owner, friend]) {
      const seated = campaigns.joinByInviteCode(user.id, campaigns.getCampaignById(table.id).inviteCode);
      if ("error" in seated) throw new Error(`could not seat a player at the thornfield: ${seated.error}`);
    }
    campaigns.setCampaignStatus(table.id, "active");
    const vex = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Vex", class: "rogue", level: 3, abilities: { str: 10, dex: 16, con: 12, int: 10, wis: 10, cha: 10 } }));
    const kara = sheets.createSheet(table.id, friend.id, 3, heroInput({ name: "Kara", class: "fighter", level: 3 }));
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: player.id }, { name: "start_encounter", args: { enemies: [{ monster: "goblin", count: 1 }] } });
    if (!started.ok) throw new Error(`the thornfield's fight did not start: ${started.error}`);
    await keepOpeningRolls(table.id);
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    if (board.width < 11 || board.height < 7) throw new Error(`the thornfield's board is too small: ${board.width}x${board.height}`);
    maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
    getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
    const [goblin] = encounterRows.listEnemies(encounter.id);
    // Kara the nearer, so the goblin's likely mark is hers.
    const at = { [goblin.id]: [6, 5], [vex.id]: [3, 3], [kara.id]: [8, 5] };
    for (const token of maps.listTokens(board.id)) {
      const [x, y] = at[token.refId] ?? [0, 0];
      maps.moveToken(token.id, x, y, 0);
    }
    const place = encounter.order.findIndex((entry) => entry.characterId === vex.id);
    if (place < 0) throw new Error("the thornfield's rogue has no place in the order");
    encounterRows.saveEncounter({ ...encounterRows.getActiveEncounter(table.id), orderReady: true, round: Math.max(1, encounter.round), turnIndex: place, turnBudget: null, legendary: { ...encounter.legendary, due: [] } });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    intentTables[viewport] = { id: table.id, goblin: goblin.id, kara: kara.id };
  }
}

// The story at its end (src/lib/dm/story-ending.ts): a saga played out and
// at rest, with the lead asked whether it stops here or goes on. One table a
// viewport, since the lead's answer settles the question for good.
const storyEndTables = {};
{
  const arcLogic = await import("../../src/lib/dm/arc-logic.ts");
  const events = await import("../../src/lib/events.ts");
  const SAGA = "The Drowned Bell of Harrowmere";
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `The Bell Beneath (${viewport})`,
      description: "A drowned bell rang under the lake, and the party bound what rang it.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Ilvane", class: "wizard", level: 3 }));
    campaigns.setStoryArc(
      table.id,
      arcLogic.restSaga(
        arcLogic.normalizeStoryArc({
          premise: "A drowned bell rings beneath the lake, and each night it rings somebody walks into the water.",
          antagonist: "The thing bound under the bell.",
          beats: [
            { text: "The party finds the way down to the drowned chapel.", status: "done", act: 1 },
            { text: "The party binds what rang the bell at the altar.", status: "done", act: 1 },
          ],
          saga: {
            title: SAGA,
            plannedActs: 1,
            sagaIndex: 1,
            sketches: [{ act: 1, title: "The Tidefather Rises", milestone: "The party settles the fate of what rang the bell.", boss: null, allies: [], hooks: [], status: "done" }],
            finaleBoss: null,
            priorSagas: [],
          },
        }),
        0,
      ),
    );
    for (const [author, content] of [
      ["dm", "The last sigil lights, a single unbroken thread of pale gold, and the bell is silent."],
      ["dm", "Corl's boat waits at the broken doors. Across the water, Harrowmere's lamps are being lit."],
    ]) {
      messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: author, userId: null, characterId: null, content });
    }
    events.publishPersisted(table.id, "story_ending", { sagaIndex: 1, state: "asked", storyEnding: { saga: SAGA, sagaIndex: 1 } });
    storyEndTables[viewport] = { id: table.id, saga: SAGA };
  }
}

// The fights of the arc run's fixes (PR 1643), per viewport. Each holds the
// lead's Wren Hale, the player's Corin Vale and a goblin that outlasts the
// scenario, on an open board:
//   wait   the AI's table on Wren's turn: End turn waits while the GM answers
//          her own move (188-end-turn-waits, which holds the reply open);
//   word   the AI's table on Wren's turn: her player's "I end my turn" ends
//          it once the narration is in, and the table reads why;
//   spent  a person's table on Wren's turn with her action and bonus action
//          used and one square of movement left: the walk that spends it ends
//          the turn, and the table reads why (191-turn-end-reason);
//   aside  the AI's table on Corin's turn: Wren can still say a short line;
//   down   the same with Wren at 0 hit points, who says nothing
//          (189-say-out-of-turn);
//   board  a person's table whose place has a layout: the fight's board holds
//          what it names, each with its label (192-place-board).
const FLOW_TITLE = "Fight Flow";
const FLOW_LAYOUT =
  "A long reading room of black brick. A heavy desk stands in the middle of the floor, and the door they came through is at the near end. A pool of still water has gathered in the east corner, and shelves line the far wall.";
const flowTables = {};
{
  const maps = await import("../../src/lib/db/battle-maps.ts");
  const encounterRows = await import("../../src/lib/db/encounters.ts");
  const { initiativeFloorFor } = await import("../../src/lib/dm/encounter-tools.ts");
  const { invokeEngine } = await import("../../src/lib/dm/invoke.ts");
  const { freshBudget } = await import("../../src/lib/dm/action-budget.ts");
  const { pcMoveBudget } = await import("../../src/lib/battlemap/view.ts");
  const { upsertCurrentLocation } = await import("../../src/lib/db/locations.ts");
  const fielded = async (viewport, part, { human = false, first = "wren", layout = "", told }) => {
    const title = `${FLOW_TITLE} (${viewport}, ${part})`;
    // A person's table is the player's to run, with the lead a player at it.
    const owner = human ? player : world.owner;
    const guest = human ? world.owner : player;
    const table = campaigns.createCampaign(owner.id, {
      title,
      description: "A goblin, two fighters and whose turn it is.",
      theme: "high-fantasy",
      maxPlayers: 6,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, ...(human ? { dmMode: "human" } : {}) },
    });
    const seated = campaigns.joinByInviteCode(guest.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) throw new Error(`could not seat the second player at ${title}: ${seated.error}`);
    campaigns.setCampaignStatus(table.id, "active");
    const wren = sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Wren Hale", class: "fighter", level: 3 }));
    const corin = sheets.createSheet(table.id, player.id, 3, heroInput({ name: "Corin Vale", class: "fighter", level: 3 }));
    if (layout) {
      upsertCurrentLocation({ campaignId: table.id, name: "The Scriptorium", layoutDescription: layout });
    }
    const started = await invokeEngine(campaigns.getCampaignById(table.id), { kind: "human", userId: owner.id }, { name: "start_encounter", args: { enemies: [{ monster: "goblin", count: 1 }] } });
    if (!started.ok) throw new Error(`the fight of ${title} did not start: ${started.error}`);
    await keepOpeningRolls(table.id);
    const encounter = encounterRows.getActiveEncounter(table.id);
    const board = maps.getBattleMapForEncounter(encounter.id);
    const [goblin] = encounterRows.listEnemies(encounter.id);
    getDatabase().prepare("UPDATE encounter_enemies SET max_hp = 200, current_hp = 200 WHERE id = ?").run(goblin.id);
    if (!layout) {
      if (board.width < 9 || board.height < 7) throw new Error(`the board of ${title} is too small: ${board.width}x${board.height}`);
      maps.setBattleMapTerrain(board.id, ".".repeat(board.width * board.height));
      getDatabase().prepare("UPDATE battle_maps SET doors_json = '{}' WHERE id = ?").run(board.id);
      // Apart, so no walk here leaves anyone's reach.
      const at = { [wren.id]: [2, 3], [corin.id]: [2, 5], [goblin.id]: [7, 4] };
      for (const token of maps.listTokens(board.id)) {
        const [x, y] = at[token.refId] ?? [0, 0];
        maps.moveToken(token.id, x, y, 0);
      }
    }
    const row = (id) => encounter.order.find((entry) => (entry.kind === "pc" ? entry.characterId : entry.enemyId) === id);
    const heroes = first === "wren" ? [row(wren.id), row(corin.id)] : [row(corin.id), row(wren.id)];
    const order = [...heroes, row(goblin.id)];
    if (order.some((entry) => !entry)) throw new Error(`the order of ${title} is missing a combatant`);
    encounterRows.saveEncounter({ ...encounterRows.getActiveEncounter(table.id), order, orderReady: true, round: Math.max(1, encounter.round), turnIndex: 0, turnBudget: null, legendary: { ...encounter.legendary, due: [] } });
    campaigns.setFloor(table.id, initiativeFloorFor(table.id) ?? { mode: "open" });
    messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content: told });
    return { id: table.id, title, wren: wren.id, corin: corin.id, goblin: goblin.id, board: board.id };
  };
  for (const viewport of ["desktop", "phone"]) {
    const wait = await fielded(viewport, "wait", { told: "The goblin backs toward the well, knife low. It is Wren's turn." });
    const word = await fielded(viewport, "word", { told: "The goblin spits in the dust and waits. It is Wren's turn." });
    const spent = await fielded(viewport, "spent", { human: true, told: "Wren's blade has already rung off the goblin's buckler this turn." });
    {
      // Her action and bonus action are used, and all of her movement but one square.
      const encounter = encounterRows.getActiveEncounter(spent.id);
      encounterRows.saveEncounter({ ...encounter, turnBudget: { ...freshBudget({ ownerId: spent.wren, round: encounter.round }), actionUsed: true, bonusUsed: true, attacksMade: 1 } });
      const token = maps.getTokenByRef(spent.board, spent.wren);
      const sheet = sheets.getSheetById(spent.wren);
      const left = () => pcMoveBudget(spent.id, encounterRows.getActiveEncounter(spent.id), maps.getBattleMapForEncounter(encounter.id), sheet, maps.getTokenByRef(spent.board, spent.wren));
      maps.moveToken(token.id, token.x, token.y, left().fullTiles - 1);
      if (left().tiles !== 1) throw new Error(`the spent table leaves Wren ${left().tiles} squares, not one`);
      spent.step = { x: token.x + 1, y: token.y };
    }
    const aside = await fielded(viewport, "aside", { first: "corin", told: "The goblin circles Corin, looking for an opening. It is Corin's turn." });
    const down = await fielded(viewport, "down", { first: "corin", told: "Wren lies still in the dust. It is Corin's turn." });
    sheets.patchSheet(down.wren, { currentHp: 0, conditions: ["unconscious", "prone"] });
    const board = await fielded(viewport, "board", { human: true, layout: FLOW_LAYOUT, told: "Something heavy drags itself toward the door of the scriptorium." });
    const dressed = maps.getBattleMapForEncounter(encounterRows.getActiveEncounter(board.id).id);
    board.labels = dressed.labels.map((label) => label.text);
    // The heroes have walked the room: a player is shown a label only where
    // their hero has been, and which squares a fresh board shows is the seed's.
    const everySquare = new Set(Array.from({ length: dressed.width * dressed.height }, (_, index) => index));
    for (const hero of [board.wren, board.corin]) {
      maps.mergeExplored(dressed.id, hero, everySquare, dressed.width * dressed.height);
    }
    for (const label of ["Desk", "Door", "Pool", "Shelves"]) {
      if (!board.labels.includes(label)) throw new Error(`the board table's place put no ${label} on its board (${board.labels.join(", ")})`);
    }
    flowTables[viewport] = { wait, word, spent, aside, down, board };
  }
}

// The world behind the party (193-town-word-and-shops, PR 1648): a shop
// opened in a town, a walk down into its cellars, a piece of news written
// meanwhile, and the party back up at the town's wharf. The arrival tells
// the news in the chat, and the town's shop is at hand from the wharf, a
// part of the town, though not from the cellars under it. One table a viewport, so each reads
// a chat of its own.
const townWordTables = {};
{
  const { handleLocationCall } = await import("../../src/lib/dm/turn-location.ts");
  const { handleOpenShop } = await import("../../src/lib/dm/shop-tools.ts");
  const { insertFact } = await import("../../src/lib/db/facts.ts");
  const { getCurrentLocation } = await import("../../src/lib/db/locations.ts");
  const { listShops, listShopsAt } = await import("../../src/lib/db/shops.ts");
  const TOWN = "Saltmere";
  const SHOP = "The Tarred Knot";
  const NEWS = "Three fishing boats fail to return.";
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Harbour Word (${viewport})`,
      description: "A harbour town where word travels faster than boats.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Wren Hale", class: "fighter", level: 3 }));
    const move = (args) => {
      const out = handleLocationCall(campaigns.getCampaignById(table.id), "move_party", JSON.stringify(args), false);
      if (out.error) throw new Error(`the party of ${table.title} could not move: ${out.error}`);
    };
    const tell = (content) => messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content });
    move({ name: TOWN, scene: "town", layoutDescription: "Slate roofs crowd down to a grey harbour, nets on every fence." });
    tell("Saltmere smells of tar and smoked eel. A chandler's door stands open under a sign of knotted rope.");
    const opened = handleOpenShop(campaigns.getCampaignById(table.id), JSON.stringify({ name: SHOP, kind: "general", size: "town" }));
    if (!opened.ok) throw new Error(`could not open ${SHOP}: ${JSON.stringify(opened)}`);
    move({ name: "The Salt Cellars", scene: "dungeon", partOf: TOWN, layoutDescription: "Low vaults of grey brick, stacked with salt barrels." });
    const below = getCurrentLocation(table.id);
    if (listShopsAt(table.id, below.id, below.name).length) {
      throw new Error(`${table.title}: a shop is at hand in the cellars`);
    }
    insertFact({ campaignId: table.id, category: "world", subject: "The Grey Fleet", fact: `Off-screen, "The Grey Fleet" advanced: ${NEWS.replace(/\.$/, "")}`, knownBy: "dm", source: "simulation", news: true });
    move({ name: `${TOWN} wharf`, scene: "harbour", partOf: TOWN, layoutDescription: "Tarred planks over black water, gulls on every post." });
    tell("Up in the daylight again, the wharf is loud with gulls, and a knot of fishwives talks low by the nets.");
    // What the scenario stands on: the shop in the town, the party at its
    // wharf, the shop at hand from there, and the news told in the chat.
    const here = getCurrentLocation(table.id);
    const shop = listShops(table.id).find((entry) => entry.name === SHOP);
    if (!here || here.name !== `${TOWN} wharf` || !shop || shop.locationId === here.id) {
      throw new Error(`${table.title}: the party is at ${here?.name} and the shop at ${shop?.locationId}`);
    }
    if (!listShopsAt(table.id, here.id, here.name).some((entry) => entry.id === shop.id)) {
      throw new Error(`${table.title}: ${SHOP} is not at hand from ${here.name}`);
    }
    const word = messages.listRecentMessages(table.id, 30).filter((message) => message.content.startsWith(`Word reaches you in ${TOWN}`));
    if (word.length !== 1 || !word[0].content.includes(NEWS)) {
      throw new Error(`${table.title}: the arrival's line is ${JSON.stringify(word.map((message) => message.content))}`);
    }
    townWordTables[viewport] = { id: table.id, town: TOWN, shop: SHOP, news: NEWS };
  }
}

// Words said as a fight breaks out (196-kept-deeds): two heroes and a friend
// of theirs in one room, no fight yet, and Corin's post already waiting. The
// scenario sends Wren's, and the storyteller opens the fight on both.
const keptTables = {};
{
  const { upsertCurrentLocation } = await import("../../src/lib/db/locations.ts");
  const { upsertNpc } = await import("../../src/lib/db/npcs.ts");
  const PLACE = "The Glass Scriptorium";
  const FRIEND = "Mother Quill";
  const CORIN_SAYS = "I attack the goblin with my longsword before it reaches her!";
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Before the Bell (${viewport})`,
      description: "A goblin in a scriptorium, and someone to stand in front of.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 5,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    const seated = campaigns.joinByInviteCode(player.id, campaigns.getCampaignById(table.id).inviteCode);
    if ("error" in seated) throw new Error(`could not seat the second player at ${table.title}: ${seated.error}`);
    campaigns.setCampaignStatus(table.id, "active");
    const wren = sheets.createSheet(table.id, world.owner.id, 5, heroInput({ name: "Wren Hale", class: "fighter", level: 5 }));
    const corin = sheets.createSheet(table.id, player.id, 5, heroInput({ name: "Corin Vale", class: "fighter", level: 5 }));
    upsertCurrentLocation({ campaignId: table.id, name: PLACE, layoutDescription: "Long tables of green glass under a high window." });
    upsertNpc({ campaignId: table.id, name: FRIEND, attitude: "friendly", location: PLACE });
    const post = (entry) => messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), ...entry });
    post({ authorType: "dm", speech: [], content: "Mother Quill lays her pen down. Behind her the far door bursts, and a goblin comes over the tables with a knife." });
    post({ authorType: "player", userId: player.id, characterId: corin.id, content: CORIN_SAYS });
    keptTables[viewport] = { id: table.id, wren: wren.id, corin: corin.id, friend: FRIEND, corinSays: CORIN_SAYS };
  }
}

// The arc card's long heading (194-arc-card-heading): a story plan with
// planned events, whose heading "Planned events (may never fire)" is wider
// than the narrow desktop panel. One table a viewport.
const arcCardTables = {};
{
  const arcLogic = await import("../../src/lib/dm/arc-logic.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Arc Card (${viewport})`,
      description: "A drowned bell rings under the lake.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 3,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 3, heroInput({ name: "Ilvane", class: "wizard", level: 3 }));
    const arc = arcLogic.normalizeStoryArc({
      premise: "A drowned bell rings beneath the lake, and each night it rings somebody walks into the water.",
      stakes: "When the ward breaks, the lake takes the shore.",
      antagonist: "The thing bound under the bell.",
      finale: "In the drowned chapel the party must choose.",
      beats: [
        { text: "The party arrives on the evening ferry.", status: "done", act: 1 },
        { text: "The residue on the lake points above the old chapel.", status: "active", act: 1 },
        { text: "Three drowned corpses drag swimmers under.", status: "pending", act: 1 },
      ],
      events: [
        { id: "ev1", kind: "ally", name: "Ferryman Corl", detail: "He rows the party out over the old quarter", trigger: "the first time the party asks for a boat", actHint: 1, status: "pending" },
        { id: "ev2", kind: "twist", name: "The bell answers", detail: "The bell rings back when its name is spoken", trigger: "someone says the name aloud near the water", actHint: 1, status: "pending" },
      ],
    });
    if (!arc || arc.events.filter((event) => event.status === "pending").length !== 2) {
      throw new Error(`the arc of ${table.title} holds no planned events: ${JSON.stringify(arc?.events)}`);
    }
    campaigns.setStoryArc(table.id, arc);
    messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content: "The ferry noses in against the pier, and the lake behind it is very still." });
    arcCardTables[viewport] = { id: table.id };
  }
}

// The long main quest and its villain (201-main-quest): an epic campaign in
// the second part of its quest. One table a viewport.
const mainQuestTables = {};
{
  const arcLogic = await import("../../src/lib/dm/arc-logic.ts");
  for (const viewport of ["desktop", "phone"]) {
    const table = campaigns.createCampaign(world.owner.id, {
      title: `Long Road (${viewport})`,
      description: "The graves of a quiet town stand open.",
      theme: "high-fantasy",
      maxPlayers: 4,
      startingLevel: 1,
      difficulty: "normal",
      gameSettings: { ttsEnabled: false, campaignLength: "epic" },
    });
    campaigns.setCampaignStatus(table.id, "active");
    sheets.createSheet(table.id, world.owner.id, 6, heroInput({ name: "Ilvane", class: "wizard", level: 6 }));
    const foe = (name) => ({ name, detail: "Serves the queen" });
    const arc = arcLogic.normalizeStoryArc({
      premise: "The river towns are sealed, and what comes down the river at night is not alive.",
      stakes: "The towns starve before the thaw.",
      antagonist: "Admiral Voss, who holds the river for the queen.",
      villain: {
        name: "Queen Maelis",
        kind: "person",
        goal: "to crown herself over the living and the dead",
        reason: "her own children were left unburied",
        steps: ["The graves are emptied", "The river towns are sealed", "The bells are silenced", "The crown is raised"],
        successor: "Chancellor Orrin",
      },
      mainQuest: {
        title: "The Unburied Crown",
        stakes: "The living bow to a dead court.",
        parts: [
          { title: "The Empty Graves", place: "Willowmere", goal: "Find who is emptying the graves", boss: foe("Sexton Grale"), acts: 5, status: "done" },
          { title: "The Sealed River", place: "The river Tarn", goal: "Break the blockade of the river towns", boss: foe("Admiral Voss"), acts: 5, status: "now" },
          { title: "The Silent Bells", place: "The high cloisters", goal: "Ring the bells that hold the dead", boss: foe("Abbess Ineth"), acts: 5, status: "ahead" },
          { title: "The Winter Crown", place: "The barrow city", goal: "Keep the crown from her head", boss: foe("Queen Maelis"), acts: 4, status: "ahead" },
        ],
        finale: "Queen Maelis is faced on the barrow throne.",
        finaleBoss: foe("Queen Maelis"),
      },
      finale: "The admiral's flagship is boarded.",
      acts: 1,
      beats: [
        { text: "A boat of refugees runs aground at the ford.", status: "active", act: 1 },
        { text: "The ferry captain has to be won over.", status: "pending", act: 1 },
      ],
      saga: {
        title: "The Sealed River",
        plannedActs: 5,
        sketches: [
          { act: 1, milestone: "A way onto the river is found", title: "Low Water", status: "detailed" },
          { act: 2, milestone: "The first chain is cut", title: "The First Chain", place: "The chain tower", boss: foe("Captain Gorse"), status: "sketch" },
        ],
        finaleBoss: foe("Admiral Voss"),
        sagaIndex: 2,
        priorSagas: [{ title: "The Empty Graves", resolution: "The sexton was brought to justice." }],
      },
    });
    if (arc?.mainQuest?.parts.length !== 4 || !arc.villain) {
      throw new Error(`the quest of ${table.title} did not read: ${JSON.stringify(arc?.mainQuest)}`);
    }
    campaigns.setStoryArc(table.id, arc);
    messages.insertCampaignMessage({ campaignId: table.id, seq: campaigns.allocateSeq(table.id), authorType: "dm", speech: [], content: "The river is black glass, and nothing on it carries a light." });
    mainQuestTables[viewport] = { id: table.id };
  }
}

const ids = {
  mainQuestTables,
  storyEndTables,
  flowTables,
  townWordTables,
  keptTables,
  arcCardTables,
  intentTables,
  canyonTables,
  partsTables,
  creatorAudit,
  fallenTables,
  storySoFarTableId: storySoFarTable.id,
  lentTables,
  leaveTables,
  clockTables,
  // The campaign's chapters on the world's Timeline, one table per viewport.
  chapterLineTables,
  auditFields,
  fightRules,
  audit1116,
  resolveTables,
  ringTables,
  itemTables,
  bench2,
  weekly,
  fromPlay,
  transcriptTables,
  codexTables,
  stashTables,
  elsewhere,
  sharedIn,
  recapReady,
  discordRecaps,
  tallies: talliesTables,
  voicesTables,
  multiclassTableId: multiclassTable.id,
  singleClassTableId: singleClassTable.id,
  qualityTurnIds,
  spellbook,
  witchBolt,
  flurryTables,
  tidesOfChaos,
  paidMoveTables,
  speciesSpells,
  noticeTables,
  attachTables,
  suggestTables,
  wieldTables,
  guessTables,
  handsTables,
  afterRollTables,
  afterAttackTables,
  wrathTables,
  afterRiderTables,
  allyTables,
  flashTables,
  touchTables,
  featureActionTables,
  evolvingTables,
  skippedTables,
  attractionTables,
  portentTables,
  digitalDiceTables,
  watchTables,
  starTables,
  heldTurnTables,
  shiftTables,
  chronalWatchTables,
  twoHandsTables,
  opportunityTables,
  steadyAimTables,
  ridebyTables,
  damageStepTables,
  healingDiceTables,
  hitDiceTables,
  recapTables,
  splitLineTables,
  prepReturn,
  prepReturnTitle: PREP_RETURN_TITLE,
  chipTables,
  offerTableId: offerTable.id,
  offerWorkshopId: offerWorkshop.id,
  offeredPregen: offeredPregen.id,
  offeredPregenName: offeredPregen.name,
  hiddenPregen: hiddenPregen.id,
  revised: ysolde.id,
  orc: grask.id,
  curioTableId: curioTable.id,
  curioShop: CURIO_SHOP,
  lead: world.owner.username,
  player: player.username,
  walker: tourAccounts[0].username,
  sharer: tourAccounts[1].username,
  heir: tourAccounts[2].username,
  password: PASSWORD,
  title: TITLE,
  lobbyTitle: LOBBY_TITLE,
  campaignId: world.campaignId,
  lobbyId: lobby.id,
  extraFeats: extraFeatTables,
  tavi: tavi.id,
  bree: bree.id,
  goblin: goblin.id,
  library: brann.id,
  libraryName: LIBRARY_NAME,
  lifeCleric: wren.id,
  lifeClericName: LIFE_NAME,
  heldFeats: sable.id,
  heldFeatsName: HELD_FEATS_NAME,
  offerId: offer.id,
  offerSummary: offer.summary,
  quietId: quiet.id,
  receiptsId: receipts.id,
  marketTableId: marketTable.id,
  marketShop: MARKET_SHOP,
  marketHeroId: marketHero.id,
  marketSecondId: marketSecond.id,
  quietTitle: QUIET_TITLE,
  quietLoreTurnId,
  tourTableId: tourTable.id,
  tourTableTitle: TOUR_TITLE,
  ama: ama.id,
  corin: corin.id,
  preparedId: prepared.id,
  preparedTitle: PREP_TITLE,
  prepSourceId: prepSource.id,
  prepSourceTitle: PREP_SOURCE_TITLE,
  closing,
  stopTables,
  questTables,
  payTables,
  wardrobe,
  tackTables,
  spotlightTables,
  unspoiledTables,
  splitTables,
  directed,
  gmTools,
  storyPrep,
  livingWorld,
  factionRanks,
  godFavour,
  longOpening,
  storyLanguages,
  fightInBuilding,
  wideFight,
  enemyTurns,
  takeOut,
  revealTables,
  castPortraitTables,
  formTables,
  petTables,
  enemyMoves,
  levelTableId: levelTable.id,
  secretsTableId: secretsTable.id,
  dragonTables,
  lateTables,
  pouchTableId: pouchTable.id,
  ritualTables,
  commandTableId: commandTable.id,
  replayTableId: replayTable.id,
  voiceTableId: voiceTable.id,
  voiceBuilderTables,
  soundTableId: soundTable.id,
  courting,
  conscience,
  masked,
  turncoat,
  gone,
  dominate,
  pileup,
  conduct,
  farScout,
  bondTables,
  knownTables,
  romanceTables,
  loreDiceTables,
  dictionaryTables,
  nameTables,
  planTables,
  arcPlanTables,
  pacts: pactTables,
  pip: pip.id,
  // Issue 548's made-up world, one table per viewport.
  regionTables,
  stoppedJourneyTables,
  // Issue 1590's two towns, one table per viewport.
  kingdomTables,
  // Issue 1352's three realms, one table per viewport.
  realmTables,
  // Issue 643's courting companion with a scene due, one per viewport.
  romancePace,
  // Every campaign a scenario opens, by id, for the app's home tiles.
  titles: {
    [levelTable.id]: "Level Table",
    [creatorAudit.sheetTableId]: "Creator Sheet Table",
    [creatorAudit.arcanumTableId]: "Arcanum Table",
    [creatorAudit.initiateTableId]: "Initiate Table",
    [secretsTable.id]: "Secrets Table",
    ...Object.fromEntries(Object.entries(dragonTables).map(([viewport, table]) => [table.id, `Dragon Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(lateTables).map(([viewport, table]) => [table.id, `Nameless Rogue (${viewport})`])),
    [pouchTable.id]: "Pouch Table",
    ...Object.fromEntries(Object.entries(ritualTables).filter(([key]) => key !== "library").map(([viewport, table]) => [table.id, `Ritual Table (${viewport})`])),
    [commandTable.id]: COMMAND_TITLE,
    [replayTable.id]: REPLAY_TITLE,
    [voiceTable.id]: VOICE_TITLE,
    ...Object.fromEntries(Object.entries(voiceBuilderTables).map(([viewport, id]) => [id, `${VOICE_BUILDER_TITLE} (${viewport})`])),
    [soundTable.id]: SOUND_TITLE,
    ...Object.fromEntries(Object.entries(courting).map(([viewport, table]) => [table.id, `${COURTING_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(conscience).map(([viewport, table]) => [table.id, `${CONSCIENCE_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(masked).map(([viewport, table]) => [table.id, `${MASKED_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(turncoat).map(([viewport, table]) => [table.id, `${TURNCOAT_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(gone).map(([viewport, table]) => [table.id, `${GONE_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(conduct).map(([viewport, table]) => [table.id, `${CONDUCT_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(farScout).map(([viewport, table]) => [table.id, `${FAR_SCOUT_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.values(weekly).map((table) => [table.id, table.title])),
    ...Object.fromEntries(Object.values(fromPlay).map((table) => [table.id, table.title])),
    ...Object.fromEntries(Object.values(transcriptTables).map((table) => [table.id, table.title])),
    ...Object.fromEntries(Object.values(codexTables).map((table) => [table.id, table.title])),
    ...Object.fromEntries(Object.values(elsewhere).map((table) => [table.id, table.title])),
    ...Object.fromEntries(Object.values(sharedIn).map((table) => [table.id, table.title])),
    ...Object.fromEntries(Object.values(talliesTables).map((table) => [table.id, table.title])),
    ...Object.fromEntries(Object.values(voicesTables).map((table) => [table.id, table.title])),
    ...Object.fromEntries(Object.entries(fallenTables).map(([viewport, id]) => [id, `The Fallen Watch (${viewport})`])),
    [storySoFarTable.id]: STORY_SO_FAR_TITLE,
    ...Object.fromEntries(Object.entries(lentTables).map(([viewport, table]) => [table.id, `${LENT_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(leaveTables).flatMap(([viewport, table]) => [[table.id, `${LEAVE_TITLE} (${viewport})`], [table.guest.id, `${LEAVE_GUEST_TITLE} (${viewport})`]])),
    ...Object.fromEntries(Object.entries(clockTables).map(([viewport, table]) => [table.id, `Clock Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(chapterLineTables).map(([viewport, table]) => [table.id, `Chapter Line (${viewport})`])),
    ...Object.fromEntries(Object.entries(auditFields).map(([viewport, table]) => [table.id, `Audit Fields Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(fightRules).map(([viewport, table]) => [table.id, `Fight Rules Table (${viewport})`])),
    ...audit1116Titles,
    ...Object.fromEntries(Object.entries(resolveTables).map(([viewport, table]) => [table.id, `${RESOLVE_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(ringTables).flatMap(([viewport, table]) => [[table.id, `Ring Table (${viewport})`], [table.study, `Ring Study (${viewport})`]])),
    ...Object.fromEntries(Object.entries(itemTables).flatMap(([viewport, table]) => [[table.id, `Item Table (${viewport})`], [table.study, `Item Study (${viewport})`]])),
    ...bench2Titles,
    ...Object.fromEntries(Object.entries(pactTables).flatMap(([kind, tables]) => Object.entries(tables).map(([viewport, table]) => [table.id, `Pact ${kind.charAt(0).toUpperCase()}${kind.slice(1)} (${viewport})`]))),
    ...Object.fromEntries(Object.entries(chipTables).map(([viewport, table]) => [table.id, `Chip Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(spellbook).map(([viewport, table]) => [table.id, `${SPELLBOOK_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(noticeTables).map(([viewport, table]) => [table.id, `${NOTICE_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(suggestTables).flatMap(([viewport, table]) => [[table.id, `${SUGGEST_FIGHT_TITLE} (${viewport})`], [table.scene, `${SUGGEST_SCENE_TITLE} (${viewport})`]])),
    ...Object.fromEntries(Object.entries(wieldTables).map(([viewport, table]) => [table.id, `${WIELD_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(guessTables).map(([viewport, table]) => [table.id, `${GUESS_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(handsTables).map(([viewport, table]) => [table.id, `${HANDS_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(afterRollTables).map(([viewport, table]) => [table.id, `${AFTER_ROLL_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(afterAttackTables).map(([viewport, table]) => [table.id, `${AFTER_ATTACK_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(wrathTables).map(([viewport, table]) => [table.id, `${WRATH_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(afterRiderTables).map(([viewport, table]) => [table.id, `${AFTER_RIDER_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(allyTables).map(([viewport, table]) => [table.id, `${ALLY_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(flashTables).map(([viewport, table]) => [table.id, `${FLASH_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(flurryTables).map(([viewport, table]) => [table.id, `${FLURRY_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(touchTables).map(([viewport, table]) => [table.id, `${TOUCH_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(featureActionTables).map(([viewport, table]) => [table.id, `${FEATURE_ACTION_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(evolvingTables).map(([viewport, table]) => [table.id, `${EVOLVING_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(skippedTables).map(([viewport, table]) => [table.id, `${SKIPPED_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(attractionTables).map(([viewport, table]) => [table.id, `${ATTRACTION_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(portentTables).map(([viewport, table]) => [table.id, `${PORTENT_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(digitalDiceTables).map(([viewport, table]) => [table.id, `${DIGITAL_DICE_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(watchTables).map(([viewport, table]) => [table.id, `${WATCH_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(starTables).map(([viewport, table]) => [table.id, `${STAR_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(heldTurnTables).map(([viewport, table]) => [table.id, `${HELD_TURN_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(shiftTables).map(([viewport, table]) => [table.id, `${SHIFT_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(chronalWatchTables).map(([viewport, table]) => [table.id, `${CHRONAL_WATCH_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(twoHandsTables).map(([viewport, table]) => [table.id, `${TWO_HANDS_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(opportunityTables).map(([viewport, table]) => [table.id, `${OPPORTUNITY_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(steadyAimTables).map(([viewport, table]) => [table.id, `${STEADY_AIM_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(ridebyTables).flatMap(([viewport, parts]) => Object.entries(parts).map(([part, table]) => [table.id, `${RIDEBY_TITLE} (${viewport}, ${part})`]))),
    ...Object.fromEntries(Object.entries(damageStepTables).map(([viewport, table]) => [table.id, `${DAMAGE_STEPS_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(healingDiceTables).map(([viewport, table]) => [table.id, `${HEALING_DICE_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(hitDiceTables).map(([viewport, table]) => [table.id, `${HIT_DICE_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(recapTables).map(([viewport, id]) => [id, `${RECAP_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(storyLanguages).map(([viewport, table]) => [table.id, `Two Languages (${viewport})`])),
    ...Object.fromEntries(Object.entries(splitLineTables).map(([viewport, id]) => [id, `${SPLIT_LINE_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(prepReturn).map(([viewport, id]) => [id, `${PREP_RETURN_TITLE} (${viewport})`])),
    [world.campaignId]: TITLE,
    [lobby.id]: LOBBY_TITLE,
    ...Object.fromEntries(Object.entries(extraFeatTables).map(([viewport, table]) => [table.id, `${EXTRA_FEATS_TITLE} (${viewport})`])),
    [quiet.id]: QUIET_TITLE,
    [marketTable.id]: MARKET_TITLE,
    ...Object.fromEntries(Object.entries(stoppedJourneyTables).map(([viewport, id]) => [id, `Tide Road (${viewport})`])),
    ...Object.fromEntries(Object.entries(regionTables).map(([viewport, id]) => [id, `${REGION_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(kingdomTables).map(([viewport, id]) => [id, `${KINGDOMS_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(realmTables).map(([viewport, table]) => [table.id, `${REALMS_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(romancePace).map(([viewport, table]) => [table.id, `${ROMANCE_PACE_TITLE} (${viewport})`])),
    [prepared.id]: PREP_TITLE,
    [tourTable.id]: TOUR_TITLE,
    [prepSource.id]: PREP_SOURCE_TITLE,
    [offerTable.id]: OFFER_TITLE,
    ...Object.fromEntries(Object.entries(closing).map(([viewport, id]) => [id, `Closing Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(bondTables).map(([viewport, table]) => [table.id, `Bonds Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(knownTables).map(([viewport, id]) => [id, `Known Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(romanceTables).map(([viewport, table]) => [table.id, `Romance Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(nameTables).map(([key, id]) => [id, key.endsWith("Gm") ? `Names GM Table (${key.slice(0, -2)})` : `Names Table (${key})`])),
    ...Object.fromEntries(Object.entries(planTables).map(([viewport, id]) => [id, `Plan Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(arcPlanTables).flatMap(([viewport, tables]) => [[tables.bare, `No Plan Table (${viewport})`], [tables.waiting, `Next Act Table (${viewport})`]])),
    ...Object.fromEntries(Object.entries(stopTables).map(([viewport, id]) => [id, `Stop Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(questTables).map(([viewport, table]) => [table.id, `Quest Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(payTables).map(([viewport, table]) => [table.id, `Pay Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(wardrobe).map(([viewport, id]) => [id, `Wardrobe (${viewport})`])),
    ...Object.fromEntries(Object.entries(tackTables).map(([viewport, id]) => [id, `Tack (${viewport})`])),
    ...Object.fromEntries(Object.entries(spotlightTables).map(([viewport, id]) => [id, `${SPOTLIGHT_TITLE} (${viewport})`])),
    ...Object.fromEntries(Object.entries(unspoiledTables).map(([viewport, id]) => [id, `Unspoiled Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(splitTables).map(([viewport, table]) => [table.id, `Split Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(directed).map(([viewport, table]) => [table.id, `Directed Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(gmTools).map(([viewport, table]) => [table.id, `GM Tools Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(partsTables).flatMap(([viewport, table]) => [[table.player.id, `Moving Hall (${viewport})`], [table.gm.id, `Moving Hall GM (${viewport})`]])),
    ...Object.fromEntries(Object.entries(storyPrep).map(([viewport, table]) => [table.id, `Story Prep Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(livingWorld).map(([viewport, table]) => [table.id, `Living World Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(godFavour).map(([viewport, table]) => [table.id, `God Favour Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(factionRanks).map(([viewport, table]) => [table.id, `Faction Ranks Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(enemyTurns).map(([viewport, table]) => [table.id, `Enemy Turn Table (${viewport})`])),
    ...Object.fromEntries(
      Object.entries(takeOut).flatMap(([viewport, { gm, lead, leadApp }]) => [[gm.id, `Take Out Table (${viewport})`], [lead.id, `Take Out Lead Table (${viewport})`], [leadApp.id, `Take Out Lead Table (${viewport}, app)`]]),
    ),
    ...Object.fromEntries(Object.entries(revealTables).map(([viewport, table]) => [table.id, `Reveal Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(castPortraitTables).map(([viewport, table]) => [table.id, `Cast Portrait Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(formTables).map(([viewport, table]) => [table.id, `Form Table (${viewport})`])),
    ...Object.fromEntries(Object.values(petTables).flatMap((parts) => Object.values(parts).map((table) => [table.id, table.title]))),
    ...Object.fromEntries(Object.entries(enemyMoves).map(([viewport, table]) => [table.id, `Enemy Moves Table (${viewport})`])),
    ...Object.fromEntries(Object.entries(dominate).flatMap(([viewport, table]) => [[table.id, `Dominate Table (${viewport})`], [table.heldId, `Held Table (${viewport})`]])),
    ...Object.fromEntries(Object.entries(keptTables).map(([viewport, table]) => [table.id, `Before the Bell (${viewport})`])),
    ...Object.fromEntries(Object.values(flowTables).flatMap((parts) => Object.values(parts).map((table) => [table.id, table.title]))),
  },
  systemLine,
  oocQuestion,
  oocAnswer,
  paragraphs: paragraphs.map((text) => text.replace(/[*_]/g, "")),
};
// The cast of a table just seeded is sent on the next tick (dm/cast.ts):
// let the last ones go before the file is copied and closed.
await new Promise((resolve) => setImmediate(resolve));
getDatabase().pragma("wal_checkpoint(TRUNCATE)");
fs.copyFileSync(process.env.SQLITE_DB_PATH, path.join(out, "world.sqlite"));
fs.writeFileSync(path.join(out, "key"), process.env.DB_ENCRYPTION_KEY);
fs.writeFileSync(path.join(out, "ids.json"), JSON.stringify(ids, null, 2));
getDatabase().close();
console.log(`seeded ${TITLE} (${world.campaignId}), ${QUIET_TITLE}, ${LOBBY_TITLE} and ${PREP_TITLE} into ${out}`);
