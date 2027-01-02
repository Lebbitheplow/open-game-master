// Which faction is in a fight (issue 1500; src/lib/dm/fight-prep-logic.ts).
// A prepared fight names one faction or culture as its own. When it is run,
// the storyteller reads one text of prep, from the nearest source: the
// fight's notes, then what its creatures say of themselves, then how that
// faction or culture fights. The text is copied when the fight begins, is
// read through no new tool and no new field, and no player is sent it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-faction-in-a-fight");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { endEncounter, getEncounterSource, listEnemies, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { preparedFightsBlock } = await import("../src/lib/dm/prepared-encounter-tool.ts");
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { createWorldEntity, getWorldDoc, updateWorldEntity, worldView } = await import("../src/lib/db/world-forge.ts");
const { fightSource } = await import("../src/lib/dm/company-fill.ts");
const { getEncounterTemplate, listEncounterTemplates } = await import("../src/lib/db/encounter-templates.ts");
const { openTestFight } = await import("../src/lib/workshop/test-fight.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { getActiveEncounter } = await import("../src/lib/db/encounters.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { exportWorldForge, importWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { compileToPack } = await import("../src/lib/workshop/to-pack.ts");
const { docTexts, readDocText, writeDocText } = await import("../src/lib/worldforge/rename-texts.ts");
const { listFactions } = await import("../src/lib/db/factions.ts");
const { listLoreEntries } = await import("../src/lib/db/lore.ts");

const world = await openWorld({ gameSettings: { dmMode: "ai" } });
for (const [name, heroClass] of [["Sword", "fighter"], ["Shield", "cleric"], ["Bow", "ranger"], ["Staff", "wizard"]]) {
  world.addHero({ class: heroClass, level: 5, name });
}

const CLAN = "Hold the ford and let the slingers work; break when the warden falls.";
const FOLK = "Never fight on dry land if the water is near.";
const HOUND = "Goes for the smallest of them and will not leave a kill.";
const made = (input) => {
  const out = createWorldEntity(world.campaignId, input);
  assert.ok(out.entity, out.error);
  return out.entity;
};
const entry = (ref) => worldView(world.campaignId).entities.find((entity) => entity.ref === ref).entry;
const clan = made({ typeId: "t_faction", name: "The Reed Clan", tagline: "They hold the river crossings.", tactics: CLAN });
const folk = made({ typeId: "t_culture", name: "River Folk", text: "They live by the water.", tactics: FOLK });
const quiet = made({ typeId: "t_faction", name: "The Silent Hand", tagline: "They say nothing." });
const base = draftFromCr("Ash Hound", 0.5);
createHomebrewMonster(world.owner.id, { ...base, stats: { ...base.stats, tactics: HOUND } }, "");

const context = () => {
  const sheets = listSheets(world.campaignId);
  return {
    campaign: world.campaign(),
    turn: createDmTurn(world.campaignId, [], "ai"),
    sheets,
    sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])),
    realDiceUserIds: new Set(),
  };
};
let count = 0;
const prepare = (source, { notes = "", enemies = [{ monster: "goblin", count: 3 }] } = {}) =>
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name: `Fight ${(count += 1)}`,
    enemies,
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes,
    extras: source ? { source } : undefined,
    createdByUserId: world.owner.id,
  });
const run = (template) => dispatchAdjudication("run_prepared_encounter", JSON.stringify({ name: template.name }), context());
const state = () => preparedFightsBlock(world.campaign());
const close = () => {
  const encounter = world.encounter();
  if (encounter) {
    endEncounter(encounter.id, "test");
  }
};
const head = (name) => `How ${name} fights, from the table's prep (secret: play the enemies by it, and never read it out): `;

await test("a faction and a culture keep how they fight; a god, a place and a person keep none", () => {
  assert.equal(entry(clan.ref).tactics, CLAN);
  assert.equal(entry(folk.ref).tactics, FOLK);
  assert.ok(!("tactics" in entry(quiet.ref)), "a faction nobody gave a text gained one");
  for (const input of [
    { typeId: "t_deity", name: "The Drowned Mother", tagline: "A god." },
    { typeId: "t_location", name: "The Ford", text: "A crossing." },
    { typeId: "t_person", name: "Old Marn", tagline: "A ferryman." },
  ]) {
    const other = made({ ...input, tactics: CLAN });
    assert.ok(!("tactics" in entry(other.ref)), `${input.name} kept a text`);
    updateWorldEntity(world.campaignId, other.ref, { tactics: CLAN });
    assert.ok(!("tactics" in entry(other.ref)), `${input.name} kept a text on an edit`);
    assert.equal(fightSource(world.campaignId, other.ref), null, `${input.name} can be a fight's source`);
  }
  assert.deepEqual(fightSource(world.campaignId, clan.ref), { name: "The Reed Clan", tactics: CLAN });
  assert.equal(fightSource(world.campaignId, quiet.ref), null, "a faction that says nothing is no source of prep");
});

await test("an edit of something else leaves the text alone, and clearing it drops the key", () => {
  updateWorldEntity(world.campaignId, clan.ref, { notes: "changed" });
  assert.equal(entry(clan.ref).tactics, CLAN);
  updateWorldEntity(world.campaignId, quiet.ref, { tactics: "Strike once." });
  assert.equal(entry(quiet.ref).tactics, "Strike once.");
  updateWorldEntity(world.campaignId, quiet.ref, { tactics: "" });
  assert.ok(!("tactics" in entry(quiet.ref)));
});

await test("the prepared fight keeps the one pointer it was saved with", () => {
  const template = prepare(clan.ref);
  assert.equal(getEncounterTemplate(template.id).extras.source, clan.ref);
  assert.ok(!("source" in getEncounterTemplate(prepare("").id).extras));
});

await test("a fight that names a faction, with no notes and creatures that say nothing, is played by how the faction fights", async () => {
  const started = await run(prepare(clan.ref));
  assert.equal(started.ok, true, JSON.stringify(started).slice(0, 300));
  assert.equal(started.tactics, `${head("The Reed Clan")}${CLAN}`);
  assert.ok(!("notes" in started));
  assert.equal(state(), `${head("The Reed Clan")}${CLAN}`);
  assert.deepEqual(getEncounterSource(world.encounter().id), { name: "The Reed Clan", tactics: CLAN });
  close();
  assert.ok(!state().includes(CLAN), "nothing of it outside the fight");
});

await test("a culture is named the same way", async () => {
  const started = await run(prepare(folk.ref));
  assert.equal(started.tactics, `${head("River Folk")}${FOLK}`);
  assert.equal(state(), `${head("River Folk")}${FOLK}`);
  close();
});

await test("the fight's own notes are nearer: they are read, and the faction's text is not", async () => {
  const started = await run(prepare(clan.ref, { notes: "They want the bell, not the party." }));
  assert.match(started.notes, /They want the bell/);
  assert.ok(!("tactics" in started));
  assert.match(state(), /They want the bell/);
  assert.ok(!state().includes(CLAN));
  close();
});

await test("what its creatures say is nearer too, until none that says it is standing", async () => {
  const started = await run(prepare(clan.ref, { enemies: [{ monster: "Ash Hound", count: 1 }, { monster: "goblin", count: 2 }] }));
  assert.match(started.tactics, /Ash Hound: Goes for the smallest/);
  assert.ok(!started.tactics.includes(CLAN));
  assert.ok(state().includes(HOUND) && !state().includes(CLAN), "one text of prep, the creature's");
  const hound = listEnemies(world.encounter().id).find((enemy) => enemy.displayName.startsWith("Ash Hound"));
  patchEnemyHp(hound.id, 0, "dead");
  assert.equal(state(), `${head("The Reed Clan")}${CLAN}`, "with the hound down, the goblins fight as the clan does");
  close();
});

await test("a later edit of the faction's page does not change a fight already begun, and the next fight has it", async () => {
  await run(prepare(clan.ref));
  updateWorldEntity(world.campaignId, clan.ref, { tactics: "Run for the boats." });
  assert.equal(state(), `${head("The Reed Clan")}${CLAN}`);
  close();
  await run(prepare(clan.ref));
  assert.equal(state(), `${head("The Reed Clan")}Run for the boats.`);
  close();
  updateWorldEntity(world.campaignId, clan.ref, { tactics: CLAN });
});

await test("a pointer to nothing says nothing: a faction with no text, an entry of another table, one that is gone", async () => {
  for (const ref of [quiet.ref, "faction:not-of-this-table", "lore:gone"]) {
    const started = await run(prepare(ref));
    assert.equal(started.ok, true, JSON.stringify(started).slice(0, 300));
    assert.ok(!("tactics" in started) && !("notes" in started), ref);
    assert.equal(state(), "", ref);
    assert.equal(getEncounterSource(world.encounter().id), null, ref);
    close();
  }
});

await test("a fight nobody prepared names no faction", async () => {
  const started = await dispatchAdjudication("start_encounter", JSON.stringify({ enemies: [{ monster: "goblin", count: 2 }], summary: "They come out of the reeds." }), context());
  assert.equal(started.ok, true, JSON.stringify(started).slice(0, 300));
  assert.ok(!("tactics" in started));
  assert.equal(state(), "");
  close();
});

await test("no player is sent it: not on the board, not in the fight's list", async () => {
  const player = { id: world.sheets().find((sheet) => sheet.userId !== world.owner.id).userId };
  await run(prepare(clan.ref));
  const board = JSON.stringify(buildPlayerMapView(world.campaignId, player.id, {}));
  const list = JSON.stringify(activePublicEncounter(world.campaignId, {}));
  assert.ok(board.length > 200 && list.length > 100, "there is a view to read");
  for (const [name, sent] of [["board", board], ["list", list]]) {
    assert.ok(!sent.includes("slingers") && !sent.includes("Reed Clan"), `the ${name} does not carry it`);
    assert.ok(!/prepared_source|preparedSource|fightSource/.test(sent), `the ${name} has no such field`);
  }
  close();
});

// ---- a fight that travels ----

// A workshop with a clan, a folk and a fight of each, the way they are made.
const prep = createWorkshop(world.owner.id, { title: "River prep" }).id;
const shopMade = (input) => {
  const out = createWorldEntity(prep, input);
  assert.ok(out.entity, out.error);
  return out.entity;
};
const OAR = "Swing low and push them off the raft.";
const raft = shopMade({ typeId: "t_faction", name: "The Raft Crew", tagline: "They work the rapids.", tactics: OAR });
const fen = shopMade({ typeId: "t_culture", name: "Fen Folk", text: "They live in the fen.", tactics: FOLK });
const fightIn = (campaignId, name, source) =>
  insertEncounterTemplate({
    campaignId,
    name,
    enemies: [{ monster: "goblin", count: 2 }],
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras: { source },
    createdByUserId: world.owner.id,
  });
const rapids = fightIn(prep, "At the rapids", raft.ref);
fightIn(prep, "In the fen", fen.ref);
const sourceIn = (campaignId, name) => listEncounterTemplates(campaignId).find((template) => template.name === name).extras.source ?? "";
const travelled = (campaignId, how) => {
  assert.equal(sourceIn(campaignId, "At the rapids"), `faction:${listFactions(campaignId).find((faction) => faction.name === "The Raft Crew").id}`, `the faction's fight, ${how}`);
  assert.equal(sourceIn(campaignId, "In the fen"), `lore:${listLoreEntries(campaignId).find((row) => row.title === "Fen Folk").id}`, `the culture's fight, ${how}`);
  assert.equal(fightSource(campaignId, sourceIn(campaignId, "At the rapids"))?.tactics, OAR, `what it is played by, ${how}`);
};

await test("a workshop's fight brought into a campaign is still its faction's, and is played by how they fight", async () => {
  const outcome = runContentImport({ sourceId: prep, campaignId: world.campaignId, selection: ["encounters", "factions", "lore", "world"], houseRulesMode: "replace" });
  assert.ok(!("error" in outcome), outcome.error);
  travelled(world.campaignId, "through an import");
  await run({ name: "At the rapids" });
  assert.equal(state(), `${head("The Raft Crew")}${OAR}`);
  close();
});

await test("a fight whose faction stayed behind arrives as nobody's, and the import counts the link it lost", () => {
  const target = createWorkshop(world.owner.id, { title: "Fights only" }).id;
  const outcome = runContentImport({ sourceId: prep, campaignId: target, selection: ["encounters"], houseRulesMode: "replace" });
  assert.deepEqual([sourceIn(target, "At the rapids"), sourceIn(target, "In the fen")], ["", ""]);
  assert.equal(outcome.unbound, 2, JSON.stringify(outcome));
});

await test("a copy of the whole workshop keeps whose fight each is", () => {
  const copy = cloneCampaign(world.owner.id, prep);
  travelled(copy.campaign.id, "through a copy");
});

await test("a workshop's bundle carries whose fight each is, by its place in the bundle, and lands it on the group that arrived", async () => {
  const exported = exportWorkshopBundle(prep, { name: "River prep", blurb: "Two fights.", inspiredBy: "Original work", shelf: "all" });
  assert.ok(!("error" in exported), exported.error);
  assert.ok(!JSON.stringify(exported.bundle.encounters).includes(raft.ref), "this server's id left in the file");
  const bundle = readBundle(JSON.stringify(exported.bundle)).bundle;
  const landed = importWorkshopBundle(world.addUser("reader").id, bundle);
  assert.ok(landed.workshopId, JSON.stringify(landed).slice(0, 300));
  travelled(landed.workshopId, "through a bundle");
  // One written before the pointer travelled carries the other server's id,
  // and one written by hand can point past the end of the list.
  for (const source of [raft.ref, "faction:#99", "lore:#0x1", 7]) {
    const old = readBundle(JSON.stringify({ ...exported.bundle, encounters: exported.bundle.encounters.map((fight) => ({ ...fight, extras: { ...fight.extras, source } })) })).bundle;
    const other = importWorkshopBundle(world.addUser(`reader ${source}`).id, old);
    assert.equal(sourceIn(other.workshopId, "At the rapids"), "", String(source));
  }
});

await test("a test of the workshop's fight is played by how the workshop's faction fights", async () => {
  updateWorldEntity(prep, raft.ref, { leadWays: { shows: "plain", falls: "next" } });
  const opened = await openTestFight({ workshop: getCampaignById(prep), userId: world.owner.id, fight: { templateId: rapids.id }, party: { kind: "stand-ins" }, runner: "person" });
  assert.equal(opened.ok, true, JSON.stringify(opened));
  assert.deepEqual(getEncounterSource(getActiveEncounter(opened.campaignId).id), { name: "The Raft Crew", tactics: OAR, leadWays: { shows: "plain", falls: "next" } });
  assert.equal(preparedFightsBlock(getCampaignById(opened.campaignId)), `${head("The Raft Crew")}${OAR}`);
});

await test("a WorldForge file carries how a faction and a culture fight and how their sides are led, and an import merges both", () => {
  const LEADS = { shows: "plain", falls: "next" };
  updateWorldEntity(prep, raft.ref, { leadWays: LEADS });
  const file = JSON.parse(JSON.stringify(exportWorldForge(prep)));
  const target = createWorkshop(world.owner.id, { title: "File back" }).id;
  const bring = (from) => {
    const out = importWorldForge(target, { id: world.owner.id }, structuredClone(from));
    assert.ok(!("error" in out), out.error);
    return out;
  };
  const there = (name) => worldView(target).entities.find((entity) => entity.name === name);
  bring(file);
  assert.deepEqual([there("The Raft Crew").entry.tactics, there("The Raft Crew").entry.leadWays], [OAR, LEADS]);
  assert.equal(there("Fen Folk").entry.tactics, FOLK);
  // Changed there since the export, unchanged here: the file's is taken, an
  // answer taken back included.
  updateWorldEntity(prep, raft.ref, { tactics: "Board from upstream.", leadWays: {} });
  assert.deepEqual(bring(exportWorldForge(prep)).conflicts, []);
  assert.equal(there("The Raft Crew").entry.tactics, "Board from upstream.");
  assert.ok(!("leadWays" in there("The Raft Crew").entry), "the answers its author took back");
  // Changed on both sides: this world's own word stands, and it is said.
  updateWorldEntity(target, there("The Raft Crew").ref, { tactics: "Sink the raft." });
  updateWorldEntity(prep, raft.ref, { tactics: OAR });
  assert.ok(bring(exportWorldForge(prep)).conflicts.some((line) => /The Raft Crew: kept your line on how they fight/.test(line)));
  assert.equal(there("The Raft Crew").entry.tactics, "Sink the raft.");
  // A file that puts either on somebody who keeps none leaves it out.
  const odd = structuredClone(file);
  odd.worldName = "Odd";
  odd.odmWorldId = "odd";
  odd.entities = [{ id: "m", name: "Old Marn", type: "Character", summary: "A ferryman.", odmFights: OAR, odmLeads: LEADS }];
  bring(odd);
  assert.ok(!("tactics" in there("Old Marn").entry) && !("leadWays" in there("Old Marn").entry));
});

await test("a world pack's report names the way a faction or a culture fights among what a pack leaves behind", () => {
  updateWorldEntity(prep, raft.ref, { leadWays: { falls: "next" } });
  const exported = exportWorkshopBundle(prep, { name: "River prep", blurb: "Two fights.", inspiredBy: "Original work", shelf: "all" });
  const left = compileToPack(readBundle(JSON.stringify(exported.bundle)).bundle).omissions.find((entry) => entry.key === "company");
  assert.deepEqual([...(left?.assets ?? [])].sort(), ["Fen Folk: how they fight", "The Raft Crew: how their sides are led", "The Raft Crew: how they fight"]);
});

await test("Rename everywhere reaches how they fight, as a text only a story reader is quoted", () => {
  const doc = { ...getWorldDoc(prep), entries: { [raft.ref]: { ...getWorldDoc(prep).entries[raft.ref], tactics: "They wait for Marla's horn." } } };
  const found = docTexts(doc, new Map([[raft.ref, "The Raft Crew"]])).find((text) => text.column === "tactics");
  assert.deepEqual([found?.value, found?.max, found?.secret], ["They wait for Marla's horn.", 160, true]);
  assert.equal(writeDocText(doc, found.id, found.column, "They wait for Mirela's horn."), true);
  assert.equal(readDocText(doc, found.id, found.column), "They wait for Mirela's horn.");
});

await finish();
