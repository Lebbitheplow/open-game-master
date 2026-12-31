// The campaign data export (src/lib/export/campaign-data.ts): the party, the
// places, who fought in each fight and where, and the times the party split
// up, as data another program can read. A player's copy holds only what the
// players' own screens show, and nobody's copy names a player or holds what a
// sheet keeps private.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-campaign-data");

const { splitsFrom, lastSaid, seenTerrain, foeEnd, placesToTell, shopsOnce } = await import("../src/lib/export/campaign-data-logic.ts");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const { applySagaChain, normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { getCampaignById, setStoryArc } = await import("../src/lib/db/campaigns.ts");
const chapters = await import("../src/lib/db/chapters.ts");
const messages = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { buildChapters, storySection } = await import("../src/lib/export/story-document.ts");
const { collectCampaignData } = await import("../src/lib/export/campaign-data.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const encounters = await import("../src/lib/db/encounters.ts");
const locations = await import("../src/lib/db/locations.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const quests = await import("../src/lib/db/quests.ts");
const shops = await import("../src/lib/db/shops.ts");
const maps = await import("../src/lib/db/battle-maps.ts");
const { updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { deleteCustomTheme, insertCustomTheme } = await import("../src/lib/db/custom-themes.ts");
const { customThemeChoice } = await import("../src/lib/custom-themes/client.ts");
const { getExportJob, exportJobFile } = await import("../src/lib/export/export-jobs.ts");

// ---- pure rules ----

const place = (name) => ({ id: name.toLowerCase(), name });

await test("a split is told by who stood where, after which fight, and where they met again", () => {
  const fights = [{ id: "f1", at: "2026-01-01T10:00" }, { id: "f2", at: "2026-01-01T12:00" }];
  const splits = splitsFrom(
    [
      { at: "2026-01-01T09:00", line: { kind: "scene", here: ["a"], to: "Mill" } },
      { at: "2026-01-01T11:00", line: { kind: "split", went: ["a", "b"], to: "Mill", stayed: ["c", "d"], from: "Docks" } },
      { at: "2026-01-01T11:10", line: { kind: "scene", here: ["c", "d"], to: "Docks" } },
      { at: "2026-01-01T12:30", line: { kind: "split", went: ["d"], to: "Tower", stayed: ["c"], from: "Docks" } },
      { at: "2026-01-01T12:40", line: { kind: "joined", arrived: ["c"], to: "Tower" } },
      { at: "2026-01-01T13:00", line: { kind: "together", to: "Tower" } },
    ],
    fights,
    place,
  );
  assert.deepEqual(splits, [
    { afterFight: "f1", groups: [{ heroes: ["c", "d"], place: place("Docks") }, { heroes: ["a", "b"], place: place("Mill") }], metAt: null },
    { afterFight: "f2", groups: [{ heroes: ["a", "b"], place: place("Mill") }, { heroes: ["c"], place: place("Docks") }, { heroes: ["d"], place: place("Tower") }], metAt: null },
    { afterFight: "f2", groups: [{ heroes: ["a", "b"], place: place("Mill") }, { heroes: ["d", "c"], place: place("Tower") }], metAt: place("Tower") },
  ]);
});

await test("a record put right corrects the split already told, and is no new parting", () => {
  const splits = splitsFrom(
    [
      { at: "2026-01-01T11:00", line: { kind: "split", went: ["a", "b"], to: "Mill", stayed: ["c"], from: "Docks" } },
      { at: "2026-01-01T11:05", line: { kind: "corrected", who: ["c"], to: "Tower" } },
      { at: "2026-01-01T13:00", line: { kind: "together", to: "Mill" } },
      { at: "2026-01-01T14:00", line: { kind: "corrected", who: ["c"], to: "Docks" } },
    ],
    [],
    place,
  );
  assert.deepEqual(splits, [{ afterFight: null, groups: [{ heroes: ["a", "b"], place: place("Mill") }, { heroes: ["c"], place: place("Tower") }], metAt: place("Mill") }]);
});

await test("what somebody said is kept once, latest last, and an unseen square is blank", () => {
  assert.deepEqual(lastSaid(["One.", "Two.", " One. ", "", "Three."], 2), ["One.", "Three."]);
  assert.equal(seenTerrain(".#~.", new Set([0, 2])), ". ~ ");
});

await test("how a fight left a combatant is read from its row, the fight's outcome and its side", () => {
  const end = (over) => foeEnd({ status: "alive", knockedOut: false, ally: false, outcome: "victory", routed: false, held: null, ...over });
  assert.equal(end({ status: "dead" }), "killed");
  assert.equal(end({ knockedOut: true }), "knocked_out");
  assert.equal(end({}), "overcome", "alive at a fight the party won: bound, sealed, talked down");
  assert.equal(end({ held: "bound" }), "bound");
  assert.equal(end({ status: "fled" }), "fled");
  // A truce marks its survivors gone from the board, the same mark as flight.
  assert.equal(end({ status: "fled", outcome: "truce" }), "yielded");
  assert.equal(end({ status: "fled", outcome: "truce", routed: true }), "fled", "one whose nerve broke ran");
  assert.equal(end({ status: "fled", outcome: "party_fled" }), "unbeaten");
  assert.equal(end({ outcome: "party_defeated" }), "unbeaten");
  assert.equal(end({ outcome: "aborted" }), undefined, "a fight the lead cut short says nothing");
  assert.equal(end({ ally: true }), "stood");
  assert.equal(end({ ally: true, status: "dead" }), "killed");
});

await test("a place that is only a name is left out; a town known by its parts, a place written up and one a way leads to are told", () => {
  const spot = (name, over = {}) => ({ id: name, name, parentName: null, visited: false, isCurrent: false, layoutDescription: "", connections: [], ...over });
  // The run's map (arc run 2026-12-26): a town nobody "stood in" but in its
  // parts, a cove the story only named, a place a misread move made.
  const places = [
    spot("Harrowmere"),
    spot("Harrowmere wharf", { parentName: "Harrowmere", visited: true, connections: ["The Sunken Stair", "A lane with no record"] }),
    spot("Dried Cove"),
    spot("The Sunken Stair"),
    spot("The Lighthouse", { layoutDescription: "Under the lamp." }),
    spot("The Drowned Lair", { hidden: true }),
    spot("The Shed"),
    spot("Nowhere At All", { parentName: "Dried Cove" }),
  ];
  const told = placesToTell(places, (place) => place.name === "The Shed").map((place) => place.name);
  assert.deepEqual(told, ["Harrowmere", "Harrowmere wharf", "The Sunken Stair", "The Lighthouse", "The Drowned Lair", "The Shed"]);
  assert.deepEqual(placesToTell([spot("Dried Cove", { isCurrent: true })], () => false).length, 1, "where the party stands is told");
});

await test("a shop opened twice by one name and kind is one shop: the one with a keeper, else the one opened last", () => {
  const shop = (name, kind, createdAt, keeper = false) => ({ name, kind, createdAt, keeper });
  const all = [
    shop("The Last Physic", "apothecary", "t1"),
    shop("The Last Provisions", "general", "t1", true),
    shop("The Last Provisions", "general", "t2", true),
    shop("The Last Physic", "apothecary", "t3", true),
    shop("the last physic", "smith", "t4"),
  ];
  assert.deepEqual(shopsOnce(all, (one) => one.keeper).map((one) => `${one.name} ${one.kind} ${one.createdAt}`), ["The Last Provisions general t2", "The Last Physic apothecary t3", "the last physic smith t4"]);
});

// ---- a table that split up, fought apart and met again ----

const world = await openWorld({ gameSettings: { ttsEnabled: false, genre: "horror" } });
const id = world.campaignId;
const gm = world.owner;
const alice = world.addUser("alice");
const mira = world.addHero({ user: alice, name: "Mira", level: 6, backstory: "BACKSTORY-WORDS", notes: "NOTES-WORDS", hopes: "HOPES-WORDS", equipment: [{ name: "Longsword", qty: 1, equipped: true }, { name: "Chain mail", qty: 1, equipped: true }, { name: "A humming rod", qty: 1, identified: false, srdName: "Wand of Secrets" }] });
const bram = world.addHero({ name: "Bram", level: 6 });
const tovin = world.addHero({ name: "Tovin", level: 6 });
const wren = world.addHero({ name: "Wren", level: 6 });
const heroes = [mira, bram, tovin, wren];

const move = async (name, ids) => {
  const out = await world.invoke("move_party", { name, visionClear: false, ...(ids ? { characterIds: ids } : {}) });
  assert.ok(out.ok, out.error);
};
const fight = async (foes) => {
  // Not beginFight, which asks everyone for initiative: those elsewhere are
  // no part of it.
  const started = await world.invoke("start_encounter", { enemies: foes });
  assert.ok(started.ok, started.error);
  const { id: fightId } = world.encounter();
  const enemies = world.enemies();
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.ok(ended.ok, ended.error);
  return { id: fightId, enemies };
};

await move("The Docks");
const first = await fight([{ monster: "goblin", count: 2 }]);
await move("The Old Mill", [mira.id, bram.id]);
// A fight of half the party, and a foe the players know only by a name.
const second = await fight([{ monster: "werewolf", name: "The Good Doctor" }]);
await move("The Docks");

const docks = locations.getLocationByName(id, "The Docks");
const mill = locations.getLocationByName(id, "The Old Mill");
locations.insertKnownLocation({ campaignId: id, name: "The Lighthouse", layoutDescription: "PREP-WORDS under the lamp." });
const lair = locations.insertKnownLocation({ campaignId: id, name: "The Drowned Lair", layoutDescription: "Under the harbour." });
locations.setLocationHidden(id, lair.id, true);
const tamsin = npcs.upsertNpc({ campaignId: id, name: "Old Tamsin", trait: "secret smuggler" });
npcs.markNpcMet(tamsin.id);
npcs.upsertNpc({ campaignId: id, name: "Quell", trait: "runs the harbour" });
shops.insertShop(id, { locationId: docks.id, name: "Tamsin's Tackle", kind: "general", keeperNpcId: tamsin.id });
quests.insertQuest({ campaignId: id, title: "Light the lamps", visibility: "party", objectives: [{ id: "o1", text: "Find oil", done: true }] });
quests.insertQuest({ campaignId: id, title: "Unmask Quell", visibility: "dm" });

const reader = (user, over = {}) => ({ userId: user.id, steersStory: false, gmCopy: false, storytellerSecrets: false, fullMap: false, ...over });
const asGm = reader(gm, { steersStory: true, gmCopy: true, storytellerSecrets: true, fullMap: true });
const players = () => collectCampaignData(id, reader(alice));
const gms = () => collectCampaignData(id, asGm);

await test("each fight says where it was and who of the party was in it", () => {
  const { fights } = players();
  assert.deepEqual(fights.map((entry) => entry.id), [first.id, second.id]);
  assert.deepEqual(fights.map((entry) => entry.place), [{ id: docks.id, name: "The Docks" }, { id: mill.id, name: "The Old Mill" }]);
  assert.deepEqual(fights[0].heroes.map((hero) => hero.id).sort(), heroes.map((hero) => hero.id).sort());
  assert.deepEqual(fights[1].heroes.map((hero) => hero.name).sort(), ["Bram", "Mira"]);
  assert.equal(fights[0].foes.length, 2);
  assert.equal(fights[0].foes[0].creature, "goblin");
});

await test("a fight from before its place was kept is placed by the story's last move", () => {
  const db = getDatabase();
  const kept = db.prepare(`SELECT location_id AS at FROM encounters WHERE id = ?`).get(second.id).at;
  db.prepare(`UPDATE encounters SET location_id = NULL WHERE id = ?`).run(second.id);
  assert.equal(encounters.getEncounter(second.id).locationId, null);
  const note = world.say("dm", "The mill leans over its dry race.");
  db.prepare(`UPDATE campaign_messages SET location_id = ?, created_at = ? WHERE id = ?`).run(mill.id, encounters.getEncounter(second.id).createdAt, note.id);
  assert.equal(players().fights[1].place.id, mill.id);
  db.prepare(`UPDATE encounters SET location_id = ? WHERE id = ?`).run(kept, second.id);
});

await test("the split is told with its groups, the fight before it and where they met", () => {
  const { splits } = players();
  assert.equal(splits.length, 1);
  assert.equal(splits[0].afterFight, first.id);
  assert.deepEqual(splits[0].groups.map((group) => [group.place.id, [...group.heroes].sort()]), [
    [docks.id, [tovin.id, wren.id].sort()],
    [mill.id, [mira.id, bram.id].sort()],
  ]);
  assert.deepEqual(splits[0].metAt, { id: docks.id, name: "The Docks" });
});

await test("a hero carries what they fight with, and nothing that is their player's own", () => {
  for (const data of [players(), gms()]) {
    const hero = data.party.find((entry) => entry.id === mira.id);
    assert.equal(hero.kind, "player");
    assert.equal(hero.level, mira.level);
    assert.deepEqual(hero.abilities, mira.abilities);
    assert.deepEqual(hero.equipment.map((item) => [item.name, item.weapon ?? item.armor ?? "", item.worn]), [["Longsword", "Longsword", true], ["Chain mail", "Chain Mail", true], ["A humming rod", "", false]]);
    assert.equal(hero.equipment[2].unidentified, true);
    const text = JSON.stringify(data);
    for (const secret of ["BACKSTORY-WORDS", "NOTES-WORDS", "HOPES-WORDS", "Wand of Secrets", alice.id, alice.username, gm.id, gm.username]) {
      assert.ok(!text.includes(secret), `${data.copy} copy holds ${secret}`);
    }
  }
});

await test("a player's copy keeps the GM's secrets out, and the GM's copy holds them", () => {
  const mine = players();
  const text = JSON.stringify(mine);
  assert.equal(mine.copy, "player");
  for (const secret of ["The Drowned Lair", "PREP-WORDS", "Unmask Quell", "Quell", "secret smuggler", "werewolf"]) {
    assert.ok(!text.includes(secret), `the players' copy holds ${secret}`);
  }
  assert.deepEqual(mine.people.map((person) => person.name), ["Old Tamsin"]);
  assert.equal(mine.fights[1].foes[0].name, "The Good Doctor");
  assert.ok(mine.places.some((entry) => entry.name === "The Lighthouse" && !entry.visited), "a place they have heard of is named");
  assert.equal(mine.places.find((entry) => entry.id === docks.id).shops.find((shop) => shop.name === "Tamsin's Tackle").keeper, tamsin.id);

  const whole = gms();
  assert.equal(whole.copy, "gm");
  assert.ok(whole.places.some((entry) => entry.id === lair.id && entry.hidden));
  assert.ok(whole.quests.some((quest) => quest.title === "Unmask Quell" && quest.secret));
  assert.ok(whole.people.some((person) => person.name === "Quell" && person.unknown && person.trait === "runs the harbour"));
  assert.equal(whole.fights[1].foes[0].creature, "werewolf");
  assert.equal(whole.fights[1].foes[0].maxHp, second.enemies[0].maxHp);
});

await test("the file names the built-in theme the table wears, whatever its setting says", () => {
  const worn = () => [players(), gms()].map((data) => data.campaign.appearance);
  assert.deepEqual(worn(), ["manor", "manor"], "a table that follows its genre");
  updateGameSettings(id, { appearanceTheme: "noir" });
  assert.deepEqual(worn(), ["noir", "noir"]);
  const own = insertCustomTheme(id, "THEME-NAME", { base: "tide", colors: null, art: {}, artDay: {} });
  updateGameSettings(id, { appearanceTheme: customThemeChoice(own.id) });
  assert.deepEqual(worn(), ["tide", "tide"], "a player-made theme, by the one it is made from");
  assert.ok(!JSON.stringify(gms()).includes(own.id), "no id of this server's");
  deleteCustomTheme(own.id);
  assert.deepEqual(worn(), ["manor", "manor"], "a theme that is gone, as the table shows it");
  updateGameSettings(id, { appearanceTheme: "genre" });
});

await test("the region map comes with where each shown place stands", () => {
  const [home] = players().realms;
  assert.equal(home.terrain.length, home.width * home.height);
  assert.ok(home.anchors[docks.id] && home.anchors[mill.id]);
  assert.ok(!home.anchors[lair.id]);
  assert.ok(gms().realms[0].anchors[lair.id]);
});

await test("a board blanks what the party never saw, and is whole for the GM", () => {
  const map = maps.getBattleMapForEncounter(first.id);
  assert.ok(map, "the fight had a board");
  const tiles = map.width * map.height;
  getDatabase().prepare(`DELETE FROM battle_explored WHERE map_id = ?`).run(map.id);
  assert.equal(players().fights[0].board, null, "a board nobody looked at is none");
  maps.mergeExplored(map.id, mira.id, new Set([0, 1]), tiles);
  maps.mergeExplored(map.id, bram.id, new Set([2]), tiles);
  const { board } = players().fights[0];
  assert.equal(board.terrain.length, tiles);
  assert.equal(board.terrain.slice(3).trim(), "");
  assert.equal(board.terrain.slice(0, 3), map.terrain.slice(0, 3));
  assert.equal(gms().fights[0].board.terrain, map.drawnTerrain);
});

await test("an unseen ambusher is in the GM's copy alone", () => {
  const map = maps.getBattleMapForEncounter(second.id);
  const token = maps.getTokenByRef(map.id, second.enemies[0].id);
  maps.setTokenHidden(token.id, true);
  assert.deepEqual(players().fights[1].foes, []);
  assert.equal(gms().fights[1].foes[0].hidden, true);
  maps.setTokenHidden(token.id, false);
});

// ---- the routes, as the dialog calls them ----

const call = async (name, user, request, params = {}) => {
  world.signIn(user);
  const mod = await world.route(name);
  return mod[request.method](request, { params: Promise.resolve({ campaignId: id, ...params }) });
};
const post = (body) => new Request("http://x/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const finished = async (jobId) => {
  for (let tries = 0; tries < 100 && getExportJob(jobId, alice.id, id).state === "running"; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return getExportJob(jobId, alice.id, id);
};

// ---- portraits ----

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const inline = (bytes, type = "png") => `data:image/${type};base64,${Buffer.from(bytes).toString("base64")}`;
// The world runs in a folder of its own, so these are its uploads.
const uploads = path.join(process.cwd(), "public", "uploads");
fs.mkdirSync(uploads, { recursive: true });
const stored = (bytes = PNG) => {
  const file = `${randomUUID()}.png`;
  fs.writeFileSync(path.join(uploads, file), bytes);
  return `/uploads/${file}`;
};
const wears = (sheet, url) => getDatabase().prepare(`UPDATE character_sheets SET portrait_json = ? WHERE id = ?`).run(url && JSON.stringify({ name: "PICTURE-NAME", url }), sheet.id);
const faceOf = (data, sheet) => data.party.find((entry) => entry.id === sheet.id).portrait;

await test("a portrait travels in the file itself, the smaller copy where there is one", () => {
  wears(mira, stored());
  const big = stored();
  const copy = Buffer.from("a smaller copy");
  fs.writeFileSync(path.join(uploads, path.basename(big).replace(".png", ".w1024.webp")), copy);
  wears(bram, big);
  npcs.setNpcPortrait(tamsin.id, stored());
  for (const data of [players(), gms()]) {
    assert.equal(faceOf(data, mira), inline(PNG));
    assert.equal(faceOf(data, bram), inline(copy, "webp"));
    assert.equal(faceOf(data, wren), null, "a hero with none has none");
    assert.equal(data.people.find((person) => person.id === tamsin.id).portrait, inline(PNG));
    assert.equal(data.portraitsLeftOut, 0);
    const text = JSON.stringify(data);
    assert.ok(!text.includes("/uploads/") && !text.includes("PICTURE-NAME"), "no path or file name of this server");
  }
});

await test("a stranger's face is in the GM's copy alone", () => {
  const secret = Buffer.concat([PNG, Buffer.from("QUELL-FACE")]);
  npcs.setNpcPortrait(npcs.getNpcByName(id, "Quell").id, stored(secret));
  assert.ok(!JSON.stringify(players()).includes(inline(secret)));
  assert.equal(gms().people.find((person) => person.name === "Quell").portrait, inline(secret));
});

await test("a portrait row can only name a picture this server saved", () => {
  fs.writeFileSync(path.join(process.cwd(), "public", "private.png"), "PRIVATE");
  for (const url of ["/uploads/../private.png", "/uploads/notes.txt", `/uploads/${randomUUID()}.png`]) {
    wears(tovin, url);
    assert.equal(faceOf(players(), tovin), null, url);
  }
  assert.equal(players().portraitsLeftOut, 0, "a picture that is gone is not one left out");
  wears(tovin, null);
});

await test("a portrait too big for the file is left out and counted, and the dialog says so", async () => {
  wears(wren, stored(Buffer.alloc(8 * 1024 * 1024 + 1)));
  const data = players();
  assert.equal(faceOf(data, wren), null);
  assert.equal(faceOf(data, mira), inline(PNG), "the others still travel");
  assert.equal(data.portraitsLeftOut, 1);
  const started = await call("campaigns/[campaignId]/export/jobs", alice, post({ format: "json" }));
  const { job } = await started.json();
  assert.match((await finished(job.id)).warnings.join(), /left out: 1/);
  wears(wren, null);
});

await test("past the file's room the party's portraits come first", () => {
  // Seven megabytes is over nine as text: the fifth is the last that fits.
  const large = Buffer.alloc(7 * 1024 * 1024);
  for (const hero of heroes) wears(hero, stored(large));
  const crowd = ["Ansel", "Berit", "Corin"].map((name) => {
    const one = npcs.upsertNpc({ campaignId: id, name });
    npcs.markNpcMet(one.id);
    npcs.setNpcPortrait(one.id, stored(large));
    return one.id;
  });
  const data = players();
  assert.ok(heroes.every((hero) => faceOf(data, hero)), "every hero kept theirs");
  assert.equal(data.people.filter((person) => crowd.includes(person.id) && person.portrait).length, 1);
  assert.equal(data.portraitsLeftOut, 2);
  for (const hero of heroes) wears(hero, null);
  for (const one of crowd) npcs.setNpcPortrait(one, "");
});

// ---- who fought on which side, and how the fight left each of them ----

await test("an ally is told from a foe, and a foe left alive says how the fight ended for it", async () => {
  // The run's last fight: the party's friend on the board beside it, and a
  // villain sealed by a rite, alive at a victory (arc run 2026-12-26).
  npcs.upsertNpc({ campaignId: id, name: "Vesh", trait: "a young scholar" });
  const travels = handleNpcState(world.campaign(), JSON.stringify({ name: "Vesh", withParty: true }));
  assert.ok(travels.ok, travels.error);
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "ogre", name: "The Tidefather" }, { monster: "goblin", name: "The Thrall" }] });
  assert.ok(started.ok, started.error);
  const fightId = world.encounter().id;
  const rows = world.enemies();
  assert.ok(rows.some((row) => row.displayName === "Vesh"), "the friend took the field");
  encounters.patchEnemyHp(rows.find((row) => row.displayName === "The Thrall").id, 0, "dead");
  const reason = "Ilvane's completed binding rite sealed the Tidefather beneath the chapel again.";
  const ended = await world.invoke("end_encounter", { outcome: "victory", reason });
  assert.ok(ended.ok, ended.error);
  assert.equal(encounters.getEncounter(fightId).endReason, reason, "the reason is kept with the fight");
  for (const data of [players(), gms()]) {
    const last = data.fights.at(-1);
    assert.equal(last.id, fightId);
    assert.equal(last.ending, reason);
    const by = Object.fromEntries(last.foes.map((foe) => [foe.name, [foe.side, foe.status, foe.end]]));
    assert.deepEqual(by, { Vesh: ["ally", "alive", "stood"], "The Tidefather": ["foe", "alive", "overcome"], "The Thrall": ["foe", "dead", "killed"] }, data.copy);
    assert.ok(!last.heroes.some((hero) => hero.name === "Vesh"), "an ally is no hero of the party");
    for (const earlier of data.fights.slice(0, -1)) {
      assert.equal(earlier.ending, "");
      assert.ok(earlier.foes.every((foe) => foe.side === "foe" && foe.end === "overcome"), "a fight with no friend in it");
    }
  }
});

// ---- where somebody was seen ----

await test("a person is seen at the place the scene stood in when the story named them, at a table with no map pictures", () => {
  // The run had no picture server: no passage was ever linked to a place,
  // and every person's seenAt was empty (arc run 2026-12-26).
  const told = world.say("dm", "Old Tamsin waves from her shed on the quay.");
  assert.equal(getDatabase().prepare(`SELECT location_id AS linked FROM campaign_messages WHERE id = ?`).get(told.id).linked, null, "no map, no link");
  for (const data of [players(), gms()]) {
    assert.deepEqual(data.people.find((person) => person.id === tamsin.id).seenAt, [docks.id], data.copy);
  }
});

// ---- what somebody said ----

await test("what a person said is told a whole line at a time, not cut where the tag stands", () => {
  const speaker = { kind: "npc", id: tamsin.id, name: "Old Tamsin" };
  messages.insertCampaignMessage({
    campaignId: id,
    seq: allocateSeq(id),
    authorType: "dm",
    content: 'Old Tamsin wipes the counter. "Rope, oil, pitons," she says, "and nothing else that moves on water." She looks at the door. "It\'s done," she says.',
    speech: [
      { line: "Rope, oil, pitons,", speaker },
      { line: "and nothing else that moves on water.", speaker },
      { line: "It's done,", speaker },
      { line: "A line from a take the table never read.", speaker },
    ],
  });
  for (const data of [players(), gms()]) {
    assert.deepEqual(data.people.find((person) => person.id === tamsin.id).said, ["Rope, oil, pitons, and nothing else that moves on water.", "It's done"], data.copy);
  }
});

// ---- places and shops ----

await test("a place the story only named is in nobody's copy, and a shop that stands twice is listed once", () => {
  const cove = locations.insertKnownLocation({ campaignId: id, name: "Dried Cove" });
  shops.insertShop(id, { locationId: mill.id, name: "Tamsin's Tackle", kind: "general" });
  for (const data of [players(), gms()]) {
    assert.ok(!data.places.some((entry) => entry.id === cove.id), `${data.copy}: a bare name is no place of the file`);
    assert.ok(!data.realms[0].anchors[cove.id], "nor a spot on its map");
    assert.ok(data.places.some((entry) => entry.name === "The Lighthouse"), "a place written up is told though nobody went");
    const tackle = data.places.flatMap((entry) => entry.shops.filter((shop) => shop.name === "Tamsin's Tackle").map((shop) => [entry.id, shop.keeper]));
    assert.deepEqual(tackle, [[docks.id, tamsin.id]], `${data.copy}: the shop with its keeper, once`);
  }
  assert.ok(gms().places.some((entry) => entry.id === lair.id), "a place the GM prepared and hid is the GM's to keep");
});

// ---- one person under two records ----

await test("a table that holds one person twice, by a name and by that name with their title, is told of one person", () => {
  // The run's pair (arc run 2026-12-26, F207), as a campaign played before
  // the fix holds it: two rows, a line under each, a shop kept by the second.
  const corl = npcs.upsertNpc({ campaignId: id, name: "Corl", gender: "Male", trait: "A weathered old ferryman who has rowed this lake for forty years." });
  const twin = npcs.upsertNpc({ campaignId: id, name: "Second Row" });
  getDatabase().prepare(`UPDATE npcs SET name = 'Ferryman Corl', created_at = ? WHERE id = ?`).run(new Date(Date.now() + 1000).toISOString(), twin.id);
  npcs.markNpcMet(corl.id);
  npcs.markNpcMet(twin.id);
  const line = (speaker, content, said) => messages.insertCampaignMessage({ campaignId: id, seq: allocateSeq(id), authorType: "dm", content, speech: [{ line: said, speaker }] });
  line({ kind: "npc", id: corl.id, name: "Corl" }, 'Corl ships his oars. "The big boat\'s still afloat."', "The big boat's still afloat.");
  line({ kind: "npc", id: twin.id, name: "Ferryman Corl" }, 'Corl looks at the lake. "All three heard it. Every one."', "All three heard it. Every one.");
  shops.insertShop(id, { locationId: docks.id, name: "The Ferry Shed", kind: "general", keeperNpcId: twin.id });
  for (const data of [players(), gms()]) {
    const told = data.people.filter((person) => /Corl/.test(person.name));
    assert.deepEqual(told.map((person) => [person.id, person.name, person.said]), [[corl.id, "Corl", ["The big boat's still afloat.", "All three heard it. Every one."]]], data.copy);
    assert.equal(data.places.find((entry) => entry.id === docks.id).shops.find((shop) => shop.name === "The Ferry Shed").keeper, corl.id, "what the second record keeps is his");
    assert.ok(!JSON.stringify(data).includes(twin.id), "the second record's id is nowhere in the file");
  }
  assert.deepEqual(gms().people.find((person) => person.id === corl.id).aliases, ["Ferryman Corl"]);
  assert.equal(players().people.find((person) => person.id === corl.id).aliases, undefined, "another name is the GM's to know");
  // Somebody the record does not call that stays a person of their own.
  const son = npcs.upsertNpc({ campaignId: id, name: "Young Corl", trait: "Corl's young son" });
  npcs.markNpcMet(son.id);
  assert.notEqual(son.id, corl.id);
  assert.ok(players().people.some((person) => person.id === son.id && person.name === "Young Corl"));
});

// ---- the dead ----

await test("a dead person has a status: by the record in the GM's copy, by what the table saw in a player's, and never as part of a name", async () => {
  // Registered with the planner's note in the name (arc run 2026-12-26,
  // F206): the name stays as the story wrote it, and the record says dead.
  const maerin = npcs.upsertNpc({ campaignId: id, name: "Maerin (deceased)" });
  assert.deepEqual([maerin.name, maerin.state.condition], ["Maerin (deceased)", "dead"]);
  assert.equal(npcs.getNpcByName(id, "Maerin (deceased)").id, maerin.id, "the name with its note still finds her");
  assert.equal(npcs.getNpcByName(id, "Maerin").id, maerin.id);
  npcs.markNpcMet(maerin.id);
  // A row recorded before that, note and all.
  const old = npcs.upsertNpc({ campaignId: id, name: "Before The Fix" });
  getDatabase().prepare(`UPDATE npcs SET name = 'Old Fenwick (deceased)' WHERE id = ?`).run(old.id);
  npcs.markNpcMet(old.id);
  assert.equal(npcs.getNpcByName(id, "Old Fenwick").id, old.id, "found by the name without its note");
  // Dead by the GM's word alone, where no player saw it.
  const quell = npcs.getNpcByName(id, "Quell");
  npcs.markNpcMet(quell.id);
  npcs.setNpcState(quell.id, { ...quell.state, condition: "dead" });
  // Dead in a fight the party fought.
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "bandit", name: "Old Tamsin" }] });
  assert.ok(started.ok, started.error);
  const row = world.enemies().find((enemy) => enemy.displayName === "Old Tamsin");
  assert.equal(row.npcId, tamsin.id, "the foe is the person");
  encounters.patchEnemyHp(row.id, 0, "dead");
  assert.ok((await world.invoke("end_encounter", { outcome: "victory" })).ok);

  const status = (data) => Object.fromEntries(data.people.map((person) => [person.name, person.status]));
  const mine = status(players());
  const whole = status(gms());
  for (const told of [mine, whole]) {
    assert.deepEqual([told.Maerin, told["Old Fenwick"], told["Old Tamsin"], told.Corl], ["dead", "dead", "dead", "alive"]);
    assert.ok(!Object.keys(told).some((name) => /deceased/i.test(name)), Object.keys(told).join(", "));
  }
  assert.equal(whole.Quell, "dead");
  assert.equal(mine.Quell, "alive", "a death the table never saw is the GM's to tell");
  npcs.setNpcState(quell.id, { ...quell.state, condition: "up" });
});

// ---- the story: what was planned, what the table was told ----

await test("the GM's copy holds the story plan and its villain; a player's holds the acts the table was told", () => {
  const vesh = npcs.getNpcByName(id, "Vesh");
  npcs.markNpcMet(vesh.id);
  setStoryArc(
    id,
    normalizeStoryArc({
      version: 3,
      premise: "A drowned bell rings again.",
      stakes: "STAKES-WORDS: the town walks into the lake.",
      antagonist: "The Tidefather, a thing bound beneath the chapel",
      finale: "FINALE-WORDS at the altar.",
      beats: [
        { text: "BEAT-ONE reach the undercroft", status: "done", act: 1 },
        { text: "BEAT-TWO read the ward", status: "active", act: 2, detail: "the gap is cut from inside" },
        { text: "BEAT-THREE the binding", status: "pending", act: 3 },
      ],
      saga: {
        title: "SAGA-TITLE",
        plannedActs: 3,
        sagaIndex: 1,
        sketches: [
          { act: 1, milestone: "MILESTONE-ONE", title: "The Ferry House", place: "Harrowmere", boss: null, status: "done" },
          { act: 2, milestone: "MILESTONE-TWO", title: "The Drowned Quarter", boss: { name: "The Wardenless", detail: "a skeletal automaton" }, status: "detailed" },
          { act: 3, milestone: "MILESTONE-THREE", title: "ACT-THREE-TITLE", boss: { name: "The Tidefather", detail: "risen" }, status: "sketch" },
        ],
        finaleBoss: { name: "The Tidefather", detail: "risen" },
        priorSagas: [],
      },
      cast: [
        { id: "np1", name: "Vesh", role: "Maerin's apprentice", agenda: "AGENDA-WORDS free the Tidefather", status: "active" },
        { id: "np2", name: "Osseth the Unbending", role: "a century-dead paladin's shade", agenda: "see the binding through", status: "active" },
      ],
      actRecaps: [{ act: 1, sagaIndex: 1, title: "The Ferry House", recap: "RECAP-ONE the party went under." }],
    }),
  );
  const open = chapters.ensureOpenChapter(id);
  const { opened } = chapters.closeChapterRow(open.id, { title: "The Tallyman's Ledger", summary: "They went under.", highlights: [], seqEnd: 5, act: 1, saga: 1 });
  chapters.setChapterAct(opened.id, 2, 1);

  const whole = gms();
  assert.deepEqual(
    [whole.story.title, whole.story.antagonist, whole.story.finaleBoss.name, whole.story.premise],
    ["SAGA-TITLE", "The Tidefather, a thing bound beneath the chapel", "The Tidefather", "A drowned bell rings again."],
  );
  assert.deepEqual(whole.story.acts.map((act) => [act.number, act.saga, act.title, act.status, act.boss?.name ?? null, act.beats.map((beat) => beat.status)]), [
    [1, 1, "The Ferry House", "done", null, ["done"]],
    [2, 1, "The Drowned Quarter", "detailed", "The Wardenless", ["active"]],
    [3, 1, "ACT-THREE-TITLE", "sketch", "The Tidefather", ["pending"]],
  ]);
  assert.equal(whole.story.acts[0].recap, "RECAP-ONE the party went under.");
  assert.deepEqual(whole.story.cast.map((entry) => [entry.name, entry.person]), [["Vesh", vesh.id], ["Osseth the Unbending", null]], "a planned person is the person of the file once the story has brought them on");
  // A link a row keeps from an earlier saga names somebody else's entry in
  // this one (the run's Vesh held the id that became her dead mentor's):
  // the person is found by name, and nobody is dead by a stale link.
  getDatabase().prepare(`UPDATE npcs SET arc_cast_id = 'np2' WHERE id = ?`).run(vesh.id);
  getDatabase().prepare(`UPDATE npcs SET arc_cast_id = 'np1' WHERE id = ?`).run(tamsin.id);
  assert.deepEqual(gms().story.cast.map((entry) => [entry.name, entry.person]), [["Vesh", vesh.id], ["Osseth the Unbending", null]]);
  assert.equal(whole.story.saga, 1);

  const mine = players();
  assert.deepEqual(mine.story, { saga: 1, acts: [{ number: 1, saga: 1, title: "The Ferry House", recap: "RECAP-ONE the party went under." }, { number: 2, saga: 1, title: "The Drowned Quarter", recap: "" }] }, "the acts played, by the names on their cards");
  const text = JSON.stringify(mine);
  for (const secret of ["STAKES-WORDS", "FINALE-WORDS", "BEAT-ONE", "BEAT-TWO", "MILESTONE-ONE", "ACT-THREE-TITLE", "AGENDA-WORDS", "SAGA-TITLE", "Wardenless", "Tidefather, a thing"]) {
    assert.ok(!text.includes(secret), `the players' copy holds ${secret}`);
  }
});

await test("a campaign that went on keeps the villain and the last fight of each saga it played, in the GM's copy alone", () => {
  // The sequel's plan takes the played saga's place in the arc: before this
  // the record of a continued campaign could name the last saga's villain only.
  const played = getCampaignById(id).storyArc;
  const sequel = normalizeStoryArc({
    version: 3,
    premise: "The lake is quiet, and something has noticed.",
    stakes: "The salt road closes.",
    antagonist: "SEQUEL-VILLAIN the Salt Regent",
    finale: "The regent is met on the causeway.",
    beats: [
      { text: "A stranger asks after the bell", status: "active", act: 1 },
      { text: "The stranger's ledger is read", status: "pending", act: 1 },
      { text: "The stranger is named", status: "pending", act: 1 },
    ],
    saga: { title: "SEQUEL-TITLE", plannedActs: 1, sagaIndex: 1, sketches: [{ act: 1, milestone: "The stranger is named", title: "The Quiet Ledger", boss: null, status: "detailed" }], finaleBoss: { name: "The Salt Regent", detail: "crowned in brine" }, priorSagas: [] },
  });
  setStoryArc(id, applySagaChain(played, sequel, "RESOLUTION-WORDS the bell was bound."));
  try {
    const whole = gms();
    assert.equal(whole.story.saga, 2);
    assert.equal(whole.story.antagonist, "SEQUEL-VILLAIN the Salt Regent", "the plan in the file is the sequel's");
    assert.deepEqual(whole.story.earlier, [
      { saga: 1, title: "SAGA-TITLE", resolution: "RESOLUTION-WORDS the bell was bound.", antagonist: "The Tidefather, a thing bound beneath the chapel", finaleBoss: { name: "The Tidefather", detail: "risen" } },
    ]);
    const text = JSON.stringify(players());
    for (const secret of ["RESOLUTION-WORDS", "Tidefather, a thing", "SEQUEL-VILLAIN"]) {
      assert.ok(!text.includes(secret), `the players' copy holds ${secret}`);
    }
  } finally {
    setStoryArc(id, played);
  }
});

await test("each chapter says its act, and the open chapter nobody has filled in is left out", () => {
  for (const data of [players(), gms()]) {
    assert.deepEqual(data.chapters, [{ number: 1, title: "The Tallyman's Ledger", summary: "They went under.", closed: true, act: 1, saga: 1 }], data.copy);
  }
  // The reading copies: no heading over nothing, and no act heading for it.
  const t = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars?.[name] ?? ""));
  const summaries = storySection(buildChapters(id, { withLines: false, t }), { id: "story", title: "The story", summaries: true, transcriptHeading: "" });
  assert.deepEqual(summaries.items.map((item) => item.heading), ["Act I: The Ferry House", "Chapter 1: The Tallyman's Ledger"]);
  // With every line asked for, the open chapter has its lines to show.
  const lines = storySection(buildChapters(id, { withLines: true, t }), { id: "story", title: "The full story", summaries: false, transcriptHeading: "" });
  assert.deepEqual(lines.items.map((item) => item.heading), ["Act I: The Ferry House", "Chapter 1: The Tallyman's Ledger", "Act II: The Drowned Quarter", "Chapter 2 (in progress)"]);
  // Named, it is a chapter under way and is told.
  const open = chapters.getOpenChapter(id);
  chapters.updateChapter(open.id, { title: "What the Water Draws" });
  assert.deepEqual(players().chapters.map((chapter) => [chapter.number, chapter.closed, chapter.act]), [[1, true, 1], [2, false, 2]]);
  chapters.updateChapter(open.id, { title: "" });
});

// ---- the door ----

await test("the dialog's job and the plain link both write the file, whole and never of one session", async () => {
  const started = await call("campaigns/[campaignId]/export/jobs", alice, post({ format: "json" }));
  assert.equal(started.status, 202);
  const { job } = await started.json();
  const file = exportJobFile(await finished(job.id));
  assert.equal(file.filename, "enforcement-campaign.json");
  assert.match(file.contentType, /^application\/json/);
  const data = JSON.parse(new TextDecoder().decode(file.bytes));
  assert.deepEqual([data.format, data.version, data.copy], ["open-game-master-campaign", 1, "player"]);

  const link = await call("campaigns/[campaignId]/export", alice, new Request("http://x/?format=json&copy=gm"));
  assert.equal((await link.json()).copy, "player", "a player asking for the GM's copy gets their own");
  const one = await call("campaigns/[campaignId]/export/jobs", alice, post({ format: "json", session: 1 }));
  assert.equal(one.status, 400);
  const refused = await call("campaigns/[campaignId]/export/jobs", alice, post({ format: "json", copy: "gm" }));
  assert.equal(refused.status, 403);
  const stranger = await call("campaigns/[campaignId]/export", world.addUser("stranger"), new Request("http://x/?format=json"));
  assert.ok(stranger.status >= 400);
});

finish();
