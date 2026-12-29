// Languages made in the workshop (issue #1609), held to the table:
//
//   - A language is kept with who speaks it and how it sounds. A name a sheet
//     or a stat block could not hold, or a published language's, is refused.
//   - The pickers at a table are offered the languages of whoever runs it.
//   - A species keeps a language whose name is not plain capitalised words.
//   - A rename follows to sheets, species, backgrounds, subclass options and
//     monsters; a bundle brings the languages its entries speak, and one that
//     lands under another name is spoken under it.
//   - A database from before the kind takes it, and keeps its rows.
//   - The GM is told of a language only on a turn it bears on, in a few words.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-custom-languages");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { listHomebrew } = await import("../src/lib/db/homebrew.ts");
const { createHomebrewMonster, listHomebrewMonsters } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { raceMechanics } = await import("../src/lib/content/mechanics.ts");
const { languageNameProblem, languagesNamedIn, renameInLanguageLine, withTableLanguages } = await import("../src/lib/homebrew/language-data.ts");
const { homebrewDataRefs, renameHomebrewDataRefs } = await import("../src/lib/homebrew/data-refs.ts");
const { renameSheetRefs, renamerOf, sheetRefNames } = await import("../src/lib/homebrew/sheet-refs.ts");
const { languagesBlock, languagesInPlay, LANGUAGES_IN_PLAY_MAX } = await import("../src/lib/dm/table-languages-logic.ts");
const { languagesBlockFor } = await import("../src/lib/dm/table-languages.ts");
const { shelfForBundle, writeShelfArrivals } = await import("../src/lib/db/workshop-bundle-shelf.ts");
const { rebuildHomebrewKinds } = await import("../src/lib/db/schema/rebuilds.ts");

const world = await openWorld({ campaign: { maxPlayers: 8 } });
const homebrew = await world.route("homebrew");
const one = await world.route("homebrew/[id]");
const content = await world.route("content/[kind]");

async function keep(kind, name, data, user = world.owner) {
  world.signIn(user);
  return call(homebrew, "POST", { kind, name, data });
}
async function made(kind, name, data, user = world.owner) {
  const out = await keep(kind, name, data, user);
  assert.equal(out.status, 201, `${name}: ${JSON.stringify(out.json)}`);
  return out.json.entry;
}

const REED = { desc: "The trade tongue of the river towns.", speakers: "River traders", sound: 'Soft and rolling: "sela" (water)' };

await test("A language keeps who speaks it and how it sounds, cut to what each holds.", async () => {
  const entry = await made("language", "Reedspeech", { ...REED, script: "dropped" });
  assert.deepEqual(entry.data, { ...REED, provenance: entry.data.provenance });
  const long = await made("language", "Longwind", { desc: "", speakers: "x".repeat(500), sound: "y".repeat(500) });
  assert.equal(long.data.speakers.length, 80);
  assert.equal(long.data.sound.length, 120);
});

await test("A name a sheet or a stat block could not hold is refused, and so is a published language's.", async () => {
  for (const [name, why] of [
    ["R".repeat(41), /keeps 40 letters at most, and this one has 41/],
    ["Reed, the old kind", /cannot hold a comma/],
    ["elvish", /published language/],
    ["Thieves’ Cant", /published language/],
  ]) {
    const out = await keep("language", name, REED);
    assert.equal(out.status, 400, `${name} was kept`);
    assert.match(out.json.error, why);
  }
  assert.equal(languageNameProblem("R".repeat(40)), null);
});

await test("A table's pickers are offered the languages of whoever runs it, and no player's own.", async () => {
  world.addHero({ name: "Owner's hero" });
  const player = { id: world.addHero({ name: "Player's hero" }).userId };
  await made("language", "Attic", REED, player);
  const at = async (query) => {
    world.signIn(player);
    const out = await call(content, "GET", undefined, { kind: "languages" }, `http://test/api/content/languages?${query}`);
    assert.equal(out.status, 200, JSON.stringify(out.json));
    return out.json;
  };
  const table = await at(`campaign=${world.campaignId}`);
  assert.deepEqual(table.results.map((row) => row.name).sort(), ["Longwind", "Reedspeech"]);
  assert.equal(table.results.find((row) => row.name === "Reedspeech").data.speakers, "River traders");
  assert.deepEqual(table.unadmitted, ["Attic"]);
  assert.deepEqual((await at("")).results.map((row) => row.name), ["Attic"]);
  // The published ones stand first and none is doubled.
  assert.deepEqual(withTableLanguages(["Common", "Elvish"], ["Reedspeech", "elvish", "Attic", "ATTIC"]), ["Common", "Elvish", "Attic", "Reedspeech"]);
});

await test("A species teaches a language whatever its name looks like, whole up to a sheet's 40 letters.", async () => {
  const names = ["Common", "Tongue of the Reeds", "Şarkı", "Thieves' cant", "The Long Song Of The Drowned River Kings"];
  const species = await made("race", "Reedfolk", { desc: "", languages: [...names, "one of your choice", "telepathy 60 ft"], languageChoice: { count: 1, from: ["The Long Song Of The Drowned River Kings", "Reedspeech"] } });
  const read = raceMechanics(species.data);
  assert.deepEqual(read.languages, names);
  assert.equal(read.bonusLanguages, 1, "the pick an older list wrote out is still a pick");
  assert.deepEqual(read.languageChoice.from, ["The Long Song Of The Drowned River Kings", "Reedspeech"]);
});

await test("Every place a sheet or an entry holds a language is read and renamed.", () => {
  const rename = renamerOf([{ kind: "language", from: "Reedspeech", to: "Marshspeech" }]);
  const sheet = {
    proficiencies: { languages: ["Common", "reedspeech"], tools: ["Reedspeech"] },
    featChoices: { linguist: { languages: ["Reedspeech"], skills: ["arcana"] } },
    extraFeats: [{ feat: "Linguist", picks: { languages: ["Reedspeech"] }, gave: { languages: ["Reedspeech"] } }],
  };
  assert.deepEqual(sheetRefNames(sheet).language, ["Common", "reedspeech", "Reedspeech"]);
  const next = renameSheetRefs(sheet, rename).sheet;
  assert.deepEqual(next.proficiencies, { languages: ["Common", "Marshspeech"], tools: ["Reedspeech"] });
  assert.deepEqual(next.featChoices.linguist, { languages: ["Marshspeech"], skills: ["arcana"] });
  assert.deepEqual([next.extraFeats[0].picks.languages, next.extraFeats[0].gave.languages], [["Marshspeech"], ["Marshspeech"]]);

  const race = { languages: ["Reedspeech"], languageChoice: { count: 1, from: ["Reedspeech", "Elvish"] }, variants: { options: [{ languages: ["Reedspeech"] }] } };
  const background = { grants: { knownLanguages: ["Reedspeech"], equipment: ["Rope"] } };
  const archetype = { spells: { 3: ["Shield"] }, choices: [{ options: [{ languages: ["Reedspeech"], spells: { 3: ["Shield"] } }] }] };
  for (const [kind, data] of [["race", race], ["background", background], ["archetype", archetype]]) {
    assert.ok(homebrewDataRefs(kind, data).language.includes("Reedspeech"), kind);
    const out = renameHomebrewDataRefs(kind, data, rename);
    assert.equal(out.changed, true, kind);
    assert.ok(!JSON.stringify(out.data).includes("Reedspeech"), `${kind}: ${JSON.stringify(out.data)}`);
  }
  // A species whose languages are still prose is left as it was written.
  assert.equal(renameHomebrewDataRefs("race", { languages: "Common" }, rename).changed, false);
  // A stat block's line is words: whole names only, and in one pass.
  assert.equal(
    renameInLanguageLine("Common, Reed, Reed Cant, Reedling, understands reed", [{ from: "Reed", to: "Reed Cant" }, { from: "Reed Cant", to: "Sedge" }]),
    "Common, Reed Cant, Sedge, Reedling, understands Reed Cant",
  );
});

await test("A rename follows to the table's sheets, the author's species and their monsters.", async () => {
  const entry = listHomebrew(world.owner.id, "language").find((row) => row.name === "Reedspeech");
  const hero = world.addHero({ name: "Tamsin", proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common", "Reedspeech"], tools: [], armor: [], weapons: [] } });
  const ferry = draftFromCr("Ferrywarden", 1);
  createHomebrewMonster(world.owner.id, { ...ferry, stats: { ...ferry.stats, languages: "Common, Reedspeech" } }, "");
  world.signIn(world.owner);
  const out = await call(one, "PATCH", { name: "Marshspeech" }, { id: entry.id }, `http://test/api/homebrew/${entry.id}`);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.deepEqual(world.sheet(hero.id).proficiencies.languages, ["Common", "Marshspeech"]);
  assert.equal(listHomebrewMonsters(world.owner.id).find((monster) => monster.draft.name === "Ferrywarden").draft.stats.languages, "Common, Marshspeech");
  assert.ok(listHomebrew(world.owner.id, "race").find((row) => row.name === "Reedfolk").data.languageChoice.from.includes("Marshspeech"));
  assert.equal(out.json.carried.characters, 1);
});

await test("A bundle of what a workshop uses brings the languages its entries speak, and lands them under the name they have there.", async () => {
  const input = { ownerUserId: world.owner.id, setting: world.campaign().gameSettings, scope: "used", statBlocks: ["Ferrywarden"], rosters: [], sheets: [], texts: [] };
  const shelf = shelfForBundle(input);
  assert.deepEqual(shelf.homebrew.map((entry) => entry.name), ["Marshspeech"], "the ferrywarden's language did not come with it");
  const importer = world.addUser("importer");
  await made("language", "Marshspeech", { ...REED, speakers: "Somebody else" }, importer);
  const landing = writeShelfArrivals(importer.id, world.campaignId, {
    manifest: { name: "The Ferry" },
    homebrew: shelf.homebrew.map(({ kind, name, data }) => ({ kind, name, data })),
    monsters: shelf.monsters.map((monster) => ({ name: monster.draft.name, desc: "", stats: monster.draft.stats })),
  });
  assert.deepEqual(landing.refused, []);
  const name = listHomebrew(importer.id, "language").map((entry) => entry.name).find((entry) => entry !== "Marshspeech");
  assert.equal(name, "Marshspeech [The Ferry]");
  assert.equal(listHomebrewMonsters(importer.id)[0].draft.stats.languages, `Common, ${name}`);
});

await test("A database from before the kind takes it, and keeps every row and column it had.", () => {
  const db = getDatabase();
  const ddl = () => db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'homebrew_entries'`).get().sql;
  const rows = () => db.prepare(`SELECT * FROM homebrew_entries WHERE kind != 'language' ORDER BY id`).all();
  const now = ddl();
  assert.match(now, /'language'/);
  const kept = db.prepare(`SELECT * FROM homebrew_entries WHERE kind = 'language'`).all();
  const before = rows();
  for (const old of ["'enhancement'", "'option_pool'", "'monster'"]) {
    // The list as a server of that age wrote it.
    const list = now.replace(/(kind IN \()([^)]*)\)/, (_, open, kinds) => `${open}${kinds.slice(0, kinds.indexOf(old) + old.length)})`);
    db.pragma("foreign_keys = OFF");
    db.exec(`CREATE TABLE aside AS SELECT * FROM homebrew_entries WHERE kind != 'language'; DROP TABLE homebrew_entries; ${list}; INSERT INTO homebrew_entries SELECT * FROM aside; DROP TABLE aside;`);
    db.pragma("foreign_keys = ON");
    assert.doesNotMatch(ddl(), /'language'/);
    rebuildHomebrewKinds(db);
    assert.match(ddl(), /'enhancement','language'\)/, old);
    assert.deepEqual(rows(), before, old);
  }
  const columns = Object.keys(kept[0]);
  const put = db.prepare(`INSERT INTO homebrew_entries (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`);
  for (const row of kept) put.run(...columns.map((column) => row[column]));
});

// ---- the GM ----

const HEROES = [{ name: "Tamsin", proficiencies: { languages: ["Common", "Marshspeech"] } }, { name: "Oke", proficiencies: { languages: ["Common"] } }];

await test("The GM is told of a language only when the newest lines name it or somebody here speaks it.", () => {
  const languages = [{ name: "Marshspeech", speakers: "River traders", sound: "soft" }, { name: "Attic", speakers: "", sound: "" }, { name: "Old Attic", speakers: "", sound: "" }];
  const block = (text, here = []) => languagesBlock(languagesInPlay({ languages, text, here }), HEROES);
  assert.equal(block("We walk on toward the marsh and speak softly."), "");
  assert.equal(block("I greet her in marshspeech."), "Languages in play:\n- Marshspeech (River traders), sounds like: soft. Of the party, only Tamsin understands it.");
  assert.equal(block("", [{ name: "Ferrywarden", line: "Common, Marshspeech" }, { name: "Wolf", line: "" }]), "Languages in play:\n- Marshspeech (River traders), sounds like: soft. Spoken here by Ferrywarden. Of the party, only Tamsin understands it. Write every line spoken in it as [Marshspeech: what it says in plain words], brackets and all, and never tell its meaning outside them; only those who understand it are shown the words.");
  assert.match(block("The door is carved in Attic."), /- Attic\. Of the party, no hero understands it\./);
  // Two at most, the ones just named first.
  const many = block("Attic, Old Attic", [{ name: "Ferrywarden", line: "Marshspeech" }]);
  assert.equal(many.split("\n- ").length - 1, LANGUAGES_IN_PLAY_MAX);
  assert.ok(!many.includes("Marshspeech"));
  assert.deepEqual(languagesNamedIn("Atticus waves", ["Attic"]), []);
});

await test("At its longest the GM's note stays under 1,250 characters.", () => {
  const long = (letter) => ({ name: letter.repeat(40), speakers: "s".repeat(80), sound: "x".repeat(120) });
  const languages = [long("a"), long("b"), long("c")];
  const here = Array.from({ length: 9 }, (_, index) => ({ name: `Ferrywarden ${index}`, line: `${"a".repeat(40)}, ${"b".repeat(40)}` }));
  const heroes = Array.from({ length: 8 }, (_, index) => ({ name: `Hero Number ${index}`, proficiencies: { languages: index ? [languages[0].name, languages[1].name] : [] } }));
  const block = languagesBlock(languagesInPlay({ languages, text: "", here }), heroes);
  assert.ok(block.length < 1_250, `${block.length} characters`);
});

await test("At the table the note reads the fight, the Cast at hand and the party; an answer to everyone names no speaker.", async () => {
  const heroes = world.sheets();
  const ask = (over = {}) => languagesBlockFor(world.campaign(), { heroes, text: "", npcs: [], place: "The Ferry", forTable: false, ...over });
  assert.equal(ask(), "");
  await world.beginFight([{ monster: "Ferrywarden" }]);
  assert.match(ask(), /- Marshspeech \(River traders\).*Spoken here by Ferrywarden.*only Tamsin understands it/);
  assert.equal(ask({ forTable: true }), "");
  await world.invoke("end_encounter", { outcome: "enemies_fled" });
  assert.equal(ask(), "");
  const npc = { name: "Old Brannoch", statBlock: "Ferrywarden", location: "The Ferry" };
  assert.match(ask({ npcs: [npc] }), /Spoken here by Old Brannoch/);
  assert.equal(ask({ npcs: [{ ...npc, location: "The Hill" }] }), "");
  const plain = await openWorld();
  assert.equal(languagesBlockFor(plain.campaign(), { heroes, text: "Marshspeech", npcs: [npc], place: "The Ferry", forTable: false }), "");
});

finish();
