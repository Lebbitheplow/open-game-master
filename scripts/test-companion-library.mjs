// A companion worth travelling with is worth keeping (a player's report: the
// builder saved her characters, but the companion she made lived only in
// that story, and starting over meant building him again).
//
//   a companion built at the table is kept in its builder's characters and
//   tied to that entry; one brought from the library, or opened from it with
//   "Change first", stays tied to its entry, and a table seats it once; a
//   companion the GM wrote in is kept with "Save to my characters" (whoever
//   runs the story, lasting companions only), its voice riding as the
//   backstory; a later save, or the campaign's end, writes its progress back.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { LEGAL_FIGHTER, PORTRAIT } from "./lib/enforce-creation.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-companion-library");

// A table of its own for each door below: a table holds two lasting
// companions, and the doors refuse a third before anything else.
async function freshTable() {
  const table = await openWorld({ gameSettings: { companions: "full" } });
  table.addHero({ name: "Lead" });
  const seat = table.addUser("player");
  table.addHero({ user: seat, name: "Player Hero" });
  return { table, seat };
}
const { table: world } = await freshTable();
const characters = await import("../src/lib/db/characters.ts");
const { finalizeNewCompanion } = await import("../src/lib/dm/companion-tools.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { linkSheetToLibrary } = await import("../src/lib/db/sheets.ts");

// Line endings as git wrote them: a Windows checkout reads CRLF.
const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// Every sheet here carries a portrait: one without asks the image backend to
// paint it, and a suite has no business on somebody's GPU queue.
const built = (name, extra = {}) => ({ ...LEGAL_FIGHTER, name, portrait: PORTRAIT, ...extra });

async function call(name, method, user, body, params = {}, table = world) {
  const route = await table.route(name);
  table.signIn(user);
  const response = await route[method](
    new Request("http://test/", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ campaignId: table.campaignId, ...params }) },
  );
  return { status: response.status, json: await response.json() };
}

const CREATE = "campaigns/[campaignId]/companions/create";
const KEEP = "campaigns/[campaignId]/companions/[characterId]/keep";
const companionsOf = (userId) => characters.listCharactersForUser(userId, "companion");
const seated = (name, table = world) => table.sheets().find((sheet) => sheet.isCompanion && sheet.name === name);

await test("a companion built at the table is kept in its builder's characters, tied to that entry", async () => {
  const before = companionsOf(world.owner.id).length;
  const made = await call(CREATE, "POST", world.owner, { sheet: built("Brannoc") });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const kept = companionsOf(world.owner.id);
  assert.equal(kept.length, before + 1, "one new entry");
  const entry = kept.find((character) => character.name === "Brannoc");
  assert.equal(entry.role, "companion");
  assert.equal(seated("Brannoc").libraryCharacterId, entry.id);
});

await test("a library companion brought in is tied to its entry, and a table seats it once", async () => {
  const { table } = await freshTable();
  const wren = characters.createCharacter(table.owner.id, 1, built("Wren"), "companion");
  const first = await call(CREATE, "POST", table.owner, { libraryCharacterId: wren.id }, {}, table);
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.equal(seated("Wren", table).libraryCharacterId, wren.id);
  const again = await call(CREATE, "POST", table.owner, { libraryCharacterId: wren.id }, {}, table);
  assert.equal(again.status, 409);
  assert.match(again.json.error, /Wren is already at this table/);
});

// Issue 661: the Add a companion dialog's "From your library" strip offered
// companions already in the party, and ones who had just walked out. It now
// asks for the ones that could still join, and the server refuses the rest:
// one at the table, and one who left, whose return is the story's.
await test("the dialog's library strip offers only companions this campaign never had, and the server agrees", async () => {
  const { table } = await freshTable();
  const owner = table.owner;
  const hollis = characters.createCharacter(owner.id, 1, built("Hollis"), "companion");
  const rowan = characters.createCharacter(owner.id, 1, built("Rowan"), "companion");
  characters.createCharacter(owner.id, 1, built("Ivo"), "companion");
  for (const entry of [hollis, rowan]) {
    const joined = await call(CREATE, "POST", owner, { libraryCharacterId: entry.id }, {}, table);
    assert.equal(joined.status, 201, JSON.stringify(joined.json));
  }
  const left = await table.invoke("dismiss_companion", { characterId: seated("Rowan", table).id, reason: "walked out" });
  assert.ok(left.ok, JSON.stringify(left));
  assert.equal(seated("Rowan", table), undefined, "Rowan's sheet has gone");

  const library = await table.route("characters");
  const offered = async (query) => {
    table.signIn(owner);
    const response = await library.GET(new Request(`http://test/api/characters?role=companion${query}`));
    return (await response.json()).characters.map((character) => character.name).sort();
  };
  assert.deepEqual(await offered(`&joinable=${table.campaignId}`), ["Ivo"], "only the one this campaign never had");
  // The character list everywhere else still shows all of them.
  assert.deepEqual(await offered(""), ["Hollis", "Ivo", "Rowan"]);

  const here = await call(CREATE, "POST", owner, { libraryCharacterId: hollis.id }, {}, table);
  assert.equal(here.status, 409);
  assert.match(here.json.error, /Hollis is already at this table/);
  const gone = await call(CREATE, "POST", owner, { libraryCharacterId: rowan.id }, {}, table);
  assert.equal(gone.status, 409, "one who left is not brought back from the library");
  assert.match(gone.json.error, /Rowan has left this party/);
  const changed = await call(CREATE, "POST", owner, { sheet: built("Rowan"), fromLibraryCharacterId: rowan.id }, {}, table);
  assert.equal(changed.status, 409, "nor through Change first");
  assert.equal(table.sheets().filter((sheet) => sheet.name === "Rowan").length, 0);

  assert.match(
    read("src/app/campaigns/[campaignId]/CompanionBuilderDialog.tsx"),
    /fetch\(`\/api\/characters\?role=companion&joinable=\$\{encodeURIComponent\(campaignId\)\}`\)/,
  );
});

await test("Change first joins tied to the entry it was opened from, which stays as it was", async () => {
  const { table } = await freshTable();
  const tam = characters.createCharacter(table.owner.id, 1, built("Tam", { backstory: "A ferryman." }), "companion");
  const before = companionsOf(table.owner.id).length;
  const made = await call(CREATE, "POST", table.owner, {
    sheet: built("Tam", { backstory: "A ferryman who lost his boat." }),
    fromLibraryCharacterId: tam.id,
  }, {}, table);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.equal(seated("Tam", table).libraryCharacterId, tam.id);
  assert.equal(companionsOf(table.owner.id).length, before, "no second entry");
  assert.equal(characters.getCharacter(tam.id).sheet.backstory, "A ferryman.");
});

await test("an entry that is not the caller's own companion is never the source", async () => {
  const { table, seat } = await freshTable();
  const theirs = characters.createCharacter(seat.id, 1, built("Osk"), "companion");
  const refused = await call(CREATE, "POST", table.owner, { sheet: built("Osk"), fromLibraryCharacterId: theirs.id }, {}, table);
  assert.equal(refused.status, 404);
  assert.equal(seated("Osk", table), undefined);
});

await test("a companion the table's GM put on a workshop's Party roster joins from the party lead's door and from add_companion by name", async () => {
  const { table } = await freshTable();
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { linkWorkshop } = await import("../src/lib/db/campaign-workshops.ts");
  const { createWorkshop } = await import("../src/lib/db/workshops.ts");
  const gm = table.addUser("gm");
  getDatabase().prepare(`UPDATE campaigns SET human_dm_user_id = ? WHERE id = ?`).run(gm.id, table.campaignId);
  const roster = createWorkshop(gm.id, { title: "The Roster" }).id;
  const elsewhere = createWorkshop(gm.id, { title: "Another Campaign" }).id;
  // A roster for another campaign of the GM's, which this table does not
  // start from: neither door draws from it.
  const stray = characters.createCharacter(gm.id, 1, built("Corwen"), "companion", elsewhere);
  const strayBrought = await call(CREATE, "POST", table.owner, { libraryCharacterId: stray.id }, {}, table);
  assert.equal(strayBrought.status, 404, "a companion from a workshop this table does not draw from was brought in");
  linkWorkshop(table.campaignId, roster);
  const maelis = characters.createCharacter(gm.id, 1, built("Maelis"), "companion", roster);
  const brought = await call(CREATE, "POST", table.owner, { libraryCharacterId: maelis.id }, {}, table);
  assert.equal(brought.status, 201, JSON.stringify(brought.json));
  assert.equal(seated("Maelis", table).libraryCharacterId, maelis.id);
  // A second roster companion, named by the GM's call: the written sheet, not
  // a stranger built from the class sent.
  const tamsin = characters.createCharacter(gm.id, 1, built("Tamsin", { gender: "Female" }), "companion", roster);
  const added = await table.invoke("add_companion", { name: "Tamsin", class: "wizard", gender: "Female", personality: "Quiet and watchful.", kind: "party" });
  assert.equal(added.ok, true, added.error ?? added.result?.error);
  assert.equal(added.result.fromRoster, true, JSON.stringify(added.result));
  assert.equal(seated("Tamsin", table).libraryCharacterId, tamsin.id);
  assert.equal(seated("Tamsin", table).class, "fighter", "built from the class sent, not the roster's sheet");
  // One of the GM's own companions on no roster is still only theirs to
  // bring (a table holds two, so on a table of its own).
  const { table: other } = await freshTable();
  getDatabase().prepare(`UPDATE campaigns SET human_dm_user_id = ? WHERE id = ?`).run(gm.id, other.campaignId);
  const hollin = characters.createCharacter(gm.id, 1, built("Hollin"), "companion");
  const refused = await call(CREATE, "POST", other.owner, { libraryCharacterId: hollin.id }, {}, other);
  assert.equal(refused.status, 404, "a companion on no roster was brought in");
  // Nor does add_companion bind the other workshop's companion by name.
  const strayAdded = await other.invoke("add_companion", { name: "Corwen", class: "wizard", gender: "Male", personality: "Dry wit.", kind: "party" });
  assert.equal(strayAdded.ok, true, strayAdded.error ?? strayAdded.result?.error);
  assert.notEqual(strayAdded.result.fromRoster, true, "add_companion bound another workshop's roster companion");
  assert.equal(seated("Corwen", other).libraryCharacterId ?? null, null);
  // A guest ally is no one's library entry, even one named like a roster
  // companion of a workshop the table draws from.
  characters.createCharacter(gm.id, 1, built("Wren"), "companion", roster);
  const guest = await table.invoke("add_companion", { name: "Wren", class: "wizard", gender: "Female", personality: "Bright.", kind: "guest" });
  assert.equal(guest.ok, true, guest.error ?? guest.result?.error);
  assert.notEqual(guest.result.fromRoster, true, "a guest ally was bound to a roster entry");
  assert.equal(seated("Wren", table).libraryCharacterId ?? null, null);
});

// One the GM wrote in, as add_companion makes it: the voice it is played
// from is its personality, and no library entry stands behind it. Its own
// table, with the room the doors above used up.
const { table: gmTable, seat: gmPlayer } = await freshTable();
const voice = "Dry wit, hums sea shanties, never sits with her back to a door.";
const { sheet: isolde } = finalizeNewCompanion(
  gmTable.campaign(),
  1,
  createSheetSchema.parse(built("Isolde", { gender: "Female", backstory: "" })),
  "party",
  voice,
);

await test("a companion the GM wrote in is kept with Save to my characters, voice and all", async () => {
  assert.equal(isolde.libraryCharacterId, null);
  const kept = await call(KEEP, "POST", gmTable.owner, {}, { characterId: isolde.id }, gmTable);
  assert.equal(kept.status, 200, JSON.stringify(kept.json));
  assert.equal(kept.json.how, "kept");
  const entry = characters.getCharacter(kept.json.characterId);
  assert.equal(entry.userId, gmTable.owner.id);
  assert.equal(entry.role, "companion");
  assert.equal(entry.sheet.gender, "Female");
  assert.equal(entry.sheet.backstory, voice, "brought to a new table, she is played from the same voice");
  assert.equal(gmTable.sheet(isolde.id).libraryCharacterId, entry.id);
});

await test("a later save writes the companion's progress back to the entry it is kept as", async () => {
  gmTable.patch(isolde.id, { gold: 77 });
  const saved = await call(KEEP, "POST", gmTable.owner, {}, { characterId: isolde.id }, gmTable);
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.equal(saved.json.how, "saved");
  assert.equal(characters.getCharacter(gmTable.sheet(isolde.id).libraryCharacterId).sheet.gold, 77);
});

// A campaign ends by two doors (src/lib/dm/campaign-end.ts): the settings'
// End the campaign, for the owner or the GM, and the party lead's answer
// when the story has reached its end. Each is walked here on a table of its
// own, through its route, with a kept companion and a player's hero that
// have both earned gold since they were last saved: a door that marked the
// campaign ended and sent nothing home would lose a whole story's progress.
async function tableToEnd(companion) {
  const { table } = await freshTable();
  const entry = characters.createCharacter(table.owner.id, 1, built(companion), "companion");
  const joined = await call(CREATE, "POST", table.owner, { libraryCharacterId: entry.id }, {}, table);
  assert.equal(joined.status, 201, JSON.stringify(joined.json));
  const hero = table.sheets().find((sheet) => !sheet.isCompanion && sheet.userId === table.owner.id);
  const heroEntry = characters.createCharacter(table.owner.id, 1, built(hero.name));
  linkSheetToLibrary(hero.id, heroEntry.id);
  table.patch(hero.id, { gold: 45 });
  table.patch(seated(companion, table).id, { gold: 120 });
  const goldAtHome = () => [characters.getCharacter(entry.id).sheet.gold, characters.getCharacter(heroEntry.id).sheet.gold];
  const atStart = goldAtHome();
  assert.notDeepEqual(atStart, [120, 45], "nothing goes home while the story is still played");
  return { table, goldAtHome, atStart };
}

await test("the campaign's end writes a kept companion's progress back, as it does a player's", async () => {
  gmTable.patch(isolde.id, { gold: 120 });
  assert.ok(characters.syncProgressToLibrary(isolde.id), "a companion's sheet syncs to the entry it is kept as");
  assert.equal(characters.getCharacter(gmTable.sheet(isolde.id).libraryCharacterId).sheet.gold, 120);

  const { table, goldAtHome } = await tableToEnd("Sefa");
  const ended = await call("campaigns/[campaignId]", "PATCH", table.owner, { status: "ended" }, {}, table);
  assert.equal(ended.status, 200, JSON.stringify(ended.json));
  assert.equal(table.campaign().status, "ended");
  assert.deepEqual(goldAtHome(), [120, 45], "End the campaign in the settings sends both home");
});

await test("the lead ending the story where it has reached its end writes a kept companion's progress back too", async () => {
  const { table, goldAtHome, atStart } = await tableToEnd("Odalys");
  const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
  const { normalizeStoryArc, restSaga, storyRests } = await import("../src/lib/dm/arc-logic.ts");
  const ENDING = "campaigns/[campaignId]/arc/ending";
  const early = await call(ENDING, "POST", table.owner, { answer: "end" }, {}, table);
  assert.equal(early.status, 409, "a story still in play is not ended by this door");
  assert.equal(table.campaign().status, "active");
  assert.deepEqual(goldAtHome(), atStart);

  // A saga of one act, played out and at rest: the state the lead is asked in.
  const played = restSaga(normalizeStoryArc({
    premise: "A bell rings under the lake.",
    stakes: "The shore empties, night by night.",
    antagonist: "The thing under the bell.",
    finale: "The party settles its fate at the altar.",
    beats: [
      { text: "The party finds the way down to the drowned chapel.", status: "done", act: 1 },
      { text: "The party binds the thing under the bell.", status: "done", act: 1 },
    ],
    saga: {
      title: "The Drowned Bell",
      plannedActs: 1,
      sagaIndex: 1,
      sketches: [{ act: 1, title: "The Quiet Shore", milestone: "The thing is bound.", boss: null, allies: [], hooks: [], status: "done" }],
      finaleBoss: null,
      priorSagas: [],
    },
    cast: [],
    events: [],
    subArcs: [],
  }), 0);
  assert.equal(storyRests(played), true, "the fixture is a story at its end");
  setStoryArc(table.campaignId, played);
  const ended = await call(ENDING, "POST", table.owner, { answer: "end" }, {}, table);
  assert.equal(ended.status, 200, JSON.stringify(ended.json));
  assert.equal(table.campaign().status, "ended");
  assert.deepEqual(goldAtHome(), [120, 45], "End the story here sends both home");
});

await test("every door that marks a campaign ended is the one that sends progress home", () => {
  // Nothing but endCampaign may write the ended status: a third door added
  // beside it would close the table and keep what the party earned.
  const writers = fs
    .readdirSync(new URL("../src", import.meta.url), { recursive: true })
    .map((name) => `src/${String(name).split("\\").join("/")}`)
    .filter((file) => /\.tsx?$/.test(file) && /setCampaignStatus\([^)]*"ended"\)/.test(read(file)));
  assert.deepEqual(writers, ["src/lib/dm/campaign-end.ts"]);
  const route = read("src/app/api/campaigns/[campaignId]/route.ts");
  assert.match(route, /if \(nextStatus === "ended"\) \{\n\s+endCampaign\(campaignId\);\n\s+\} else \{\n\s+setCampaignStatus\(campaignId, nextStatus\);/, "the settings' status change never writes ended itself");
});

await test("only whoever runs the story keeps a companion, and only a lasting one", async () => {
  const refused = await call(KEEP, "POST", gmPlayer, {}, { characterId: isolde.id }, gmTable);
  assert.equal(refused.status, 403);
  const { sheet: guest } = finalizeNewCompanion(gmTable.campaign(), 1, createSheetSchema.parse(built("Watchman")), "guest", "A tired soldier.");
  const scene = await call(KEEP, "POST", gmTable.owner, {}, { characterId: guest.id }, gmTable);
  assert.equal(scene.status, 400);
  assert.match(scene.json.error, /not a lasting companion/);
});

await test("a second keeper of a kept companion gets a copy of their own, and the sheet stays tied to the first", async () => {
  const lead = gmTable.addUser("lead");
  const stranger = characters.createCharacter(lead.id, 1, built("Mara"), "companion");
  const { keepCompanion } = await import("../src/lib/characters/keep-companion.ts");
  const sheetsDb = await import("../src/lib/db/sheets.ts");
  const { sheet: mara } = finalizeNewCompanion(gmTable.campaign(), 1, createSheetSchema.parse(built("Mara")), "party", "Quiet.", stranger.id);
  const copied = keepCompanion(sheetsDb.getSheetById(mara.id), gmTable.owner.id);
  assert.equal(copied.how, "copied");
  assert.notEqual(copied.character.id, stranger.id);
  assert.equal(gmTable.sheet(mara.id).libraryCharacterId, stranger.id);
});

await test("the card offers it to whoever runs the story, and a repaint reads the kept entry's look", () => {
  const panel = read("src/app/campaigns/[campaignId]/PartyPanel.tsx");
  assert.match(panel, /sheet\.isCompanion && steersStory && canKeep && sheet\.companionKind === "party" && !sheet\.summon \? \(\n\s+<CompanionKeepButton/);
  const paint = read("src/app/api/campaigns/[campaignId]/companions/[characterId]/portrait/route.ts");
  assert.match(paint, /appearance: kept\?\.sheet\.appearance,\n\s+ancestry: kept\?\.sheet\.racialChoices\?\.ancestry,/);
  assert.match(read("src/app/campaigns/[campaignId]/CompanionBuilderDialog.tsx"), /fromLibraryCharacterId: tweaking\.id/);
});

await test("an older host, with no keep route, offers no Save to my characters and promises no keeping", async () => {
  const { hostOffers } = await import("../src/lib/use-capabilities.ts");
  const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");
  assert.equal(SERVER_FEATURES.keepCompanion, true, "this server says it has the route");
  const older = { story: { configured: true, reachable: true }, utility: { configured: true }, images: { configured: false, reachable: false, backend: "comfyui" }, tts: { configured: false, reachable: false }, stt: { configured: false }, voice: { enabled: false, mode: "off" } };
  assert.equal(hostOffers(older, "keepCompanion"), false);
  assert.equal(hostOffers({ ...older, features: { keepCompanion: true } }, "keepCompanion"), true);
  assert.match(read("src/app/campaigns/[campaignId]/PartyPanel.tsx"), /const canKeep = hostOffers\(capabilities, "keepCompanion"\);/);
  assert.match(read("src/app/campaigns/[campaignId]/CompanionBuilderDialog.tsx"), /const keepsCompanions = hostOffers\(useCapabilities\(\), "keepCompanion"\);[\s\S]*\{keepsCompanions \? ` \$\{t\("They are kept in your characters too, so another campaign can bring them along\."\)\}`/);
});

// A builder companion's personality is the persona its player chose, not a
// copy of its backstory (issue 1234): the column used to be handed the
// backstory whole, so the planner and GAME STATE read the opening of a life
// story as who the companion is, and the person behind the sheet was seeded
// from it.
await test("a companion built at the table is who its persona says, and its backstory stays its backstory", async () => {
  const { table } = await freshTable();
  const backstory = "Born on the river barges, Pell learned to swim before he could walk and to lie before he could swim.";
  const persona = { trait: "Hums when he is nervous", ideal: "Freedom", bond: "", flaw: "Cannot keep a secret" };
  const made = await call(CREATE, "POST", table.owner, { sheet: built("Pell", { backstory, persona }) }, {}, table);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const pell = seated("Pell", table);
  assert.equal(pell.personality, 'trait "Hums when he is nervous"; ideal "Freedom"; flaw "Cannot keep a secret"');
  assert.equal(pell.backstory, backstory);
  const { getNpcByName } = await import("../src/lib/db/npcs.ts");
  assert.doesNotMatch(getNpcByName(table.campaignId, "Pell")?.trait ?? "", /river barges/, "the person behind the sheet is not seeded from the backstory");
  const { partyCompositionContext } = await import("../src/lib/dm/arc.ts");
  const planned = partyCompositionContext(table.campaignId);
  assert.match(planned, /Pell is an AI party companion \(personality: trait "Hums when he is nervous"/);
  assert.doesNotMatch(planned, /river barges/);

  // With no persona, the backstory stands in, and the planner is told it is one.
  const plain = await call(CREATE, "POST", table.owner, { sheet: built("Wynn", { backstory: "A shepherd from the high moors." }) }, {}, table);
  assert.equal(plain.status, 201, JSON.stringify(plain.json));
  assert.equal(seated("Wynn", table).personality, "A shepherd from the high moors.");
  assert.match(partyCompositionContext(table.campaignId), /Wynn is an AI party companion \(backstory: A shepherd from the high moors\.\)/);
});

await test("every door that seats a character as a companion reads its persona", () => {
  for (const file of [
    "src/app/api/campaigns/[campaignId]/companions/create/route.ts",
    "src/app/api/campaigns/[campaignId]/companions/adopt/route.ts",
    "src/lib/workshop/test-fight.ts",
  ]) {
    const source = read(file);
    assert.match(source, /companionPersonality\(/, file);
    assert.doesNotMatch(source, /"party", input\.backstory|personality: admitted\.sheet\.backstory|sheet\.personality \|\| sheet\.backstory/, file);
  }
});

finish();
