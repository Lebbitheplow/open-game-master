// How to say a name (src/lib/worldforge/say.ts). A WorldForge entry of any
// type may carry one short line on how its name is spoken. The rules held
// here:
//   - the line is one line of the author's text, trimmed and capped, and an
//     entry without one keeps no slot for it;
//   - it is set and cleared like the entry's other fields, on every shelf
//     and on a type the author made, and two authors' edits to it clash
//     like any other field's;
//   - a player is sent it only with the page or card whose title is that
//     name (a lore entry, a person's or a place's Codex page, a faction's
//     row), never with a name in a list, and never for an entry they may
//     not read;
//   - the storyteller is given it only with an entry given in full, with one
//     rule, and Ask's card of the entry holds it;
//   - every way an entry travels keeps it: a WorldForge file out and back,
//     a second import of that file, a workshop bundle, a copy to a table,
//     a lore entry made a god, and a connected agent's drafting tool.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-world-say");
const { SAY_MAX, SAY_LABEL, SAY_RULE, readSay, sayOf, saySlot, saysOnShelf, withSay, sayNote } = await import("../src/lib/worldforge/say.ts");
const { readEntry, readDoc, KEPT_KEYS } = await import("../src/lib/worldforge/model.ts");
const { EDITABLE_KEYS, EDITABLE_LABELS, editableOf, changesSince } = await import("../src/lib/worldforge/entry-merge.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { applyWorldImport, exportWorldForge, importWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { worldView, createWorldEntity, updateWorldEntity, patchWorldDoc, saysOf } = await import("../src/lib/db/world-forge.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { worldForPrompt } = await import("../src/lib/dm/world-prompt.ts");
const { askPassages } = await import("../src/lib/worldforge/ask.ts");
const { playerWorld } = await import("../src/lib/worldforge/player-view-logic.ts");
const { listLoreEntries, updateLoreEntry } = await import("../src/lib/db/lore.ts");
const { listFactions } = await import("../src/lib/db/factions.ts");
const { listNpcs } = await import("../src/lib/db/npcs.ts");
const { listLocations } = await import("../src/lib/db/locations.ts");
const { godFromLore } = await import("../src/lib/db/lore-god.ts");
const { readCodex, readCodexEntry } = await import("../src/lib/codex/codex.ts");
const { AUTHORING_TOOLS } = await import("../src/lib/agents/authoring-tools.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");

const raw = fs.readFileSync(new URL("./fixtures/worldforge-saltmarch.json", import.meta.url), "utf8");
const world = await openWorld();
const owner = { id: world.owner.id };

function openAsWorkshop(text) {
  const read = readBundle(text);
  assert.ok(!("error" in read), read.error);
  const { workshopId } = importWorkshopBundle(owner.id, read.bundle);
  const result = applyWorldImport(workshopId, owner, read.worldForge);
  assert.ok(!("error" in result), result.error);
  return workshopId;
}

const workshopId = openAsWorkshop(raw);
const entityIn = (id, name) => worldView(id).entities.find((entry) => entry.name === name);
const entity = (name) => entityIn(workshopId, name);
const SAID = { "Ivo Brannock": "EE-voh BRAN-uk", Gullhaven: "GULL-hay-vun", "The Saltcoats": "SAWLT-kohts", "The Brine Horn": "bryne HORN" };

await test("The line is one line of text, trimmed and capped; anything else is no line.", () => {
  assert.equal(readSay("  shoo-LAN  "), "shoo-LAN");
  assert.equal(readSay("shoo\n  LAN\tnow"), "shoo LAN now", "a line break is not kept");
  assert.equal(readSay("x".repeat(200)).length, SAY_MAX);
  assert.equal(readSay(`${"x".repeat(SAY_MAX - 1)} yz`), "x".repeat(SAY_MAX - 1), "a cut never ends on a space");
  for (const not of [undefined, null, 7, ["shoo"], { say: "shoo" }, "   "]) assert.equal(readSay(not), "");
  assert.deepEqual(saySlot("  "), {});
  assert.deepEqual(saySlot(" shoo "), { say: "shoo" });
  assert.equal(sayOf(undefined), "");
  assert.equal(sayNote({ say: "shoo-LAN" }), 'said "shoo-LAN"');
  assert.equal(sayNote({}), "");
});

await test("An entry without a line keeps no slot for it, so a world made before reads as it did.", () => {
  assert.equal("say" in readEntry({}), false);
  assert.equal("say" in readEntry({ say: "   " }), false);
  assert.equal(readEntry({ say: " shoo-LAN " }).say, "shoo-LAN");
  const old = { entries: { "npc:a": { article: "Old." } } };
  assert.equal(JSON.stringify(readDoc(old).entries["npc:a"]).includes("say"), false);
  assert.equal(readDoc({ entries: { "npc:a": { say: "AY" } } }).entries["npc:a"].say, "AY");
});

await test("It is set and cleared like any field of the entry, on every shelf and on a type the author made.", () => {
  for (const [name, say] of Object.entries(SAID)) {
    const saved = updateWorldEntity(workshopId, entity(name).ref, { say: `  ${say} ` });
    assert.equal(saved.entity?.entry.say, say, `${name}: ${saved.error ?? "not kept"}`);
  }
  assert.deepEqual([...new Set(Object.keys(SAID).map((name) => entity(name).shelf))].sort(), ["faction", "location", "lore", "npc"]);
  // A save of something else leaves it alone.
  assert.equal(updateWorldEntity(workshopId, entity("Gullhaven").ref, { notes: "Check the tide tables." }).entity.entry.say, SAID.Gullhaven);
  const { doc } = worldView(workshopId);
  patchWorldDoc(workshopId, { types: [...doc.types, { id: "t_ship", name: "Ship", color: "#3d9e9e", shelf: "lore", loreCategory: "other", fields: [] }] });
  const ship = createWorldEntity(workshopId, { typeId: "t_ship", name: "The Xiulan", text: "A salt barge.", say: "shoo-LAN" });
  assert.equal(ship.entity?.entry.say, "shoo-LAN", ship.error);
  const cleared = updateWorldEntity(workshopId, ship.entity.ref, { say: "" });
  assert.equal("say" in cleared.entity.entry, false, "an emptied line leaves no slot behind");
  updateWorldEntity(workshopId, ship.entity.ref, { say: "shoo-LAN" });
});

await test("The editor sends it as a field of its own, and two authors' lines clash like any other field.", () => {
  assert.ok(EDITABLE_KEYS.includes("say") && KEPT_KEYS.includes("say"));
  assert.equal(EDITABLE_LABELS.say, SAY_LABEL);
  const { doc } = worldView(workshopId);
  const opened = editableOf(doc, entity("Gullhaven"));
  assert.equal(opened.say, SAID.Gullhaven);
  assert.equal(editableOf(doc, entity("Mira Fenn")).say, "", "an entry with none opens with an empty input");
  const { patch, base } = changesSince(opened, { ...opened, say: "GULL-haven" });
  assert.deepEqual([patch, base], [{ say: "GULL-haven" }, { say: SAID.Gullhaven }]);
  updateWorldEntity(workshopId, entity("Gullhaven").ref, { say: "GUL-a-ven" });
  const clash = updateWorldEntity(workshopId, entity("Gullhaven").ref, { ...patch, base });
  assert.equal(clash.status, 409);
  assert.deepEqual(clash.conflicts, [{ key: "say", label: SAY_LABEL, theirs: "GUL-a-ven" }]);
  assert.equal(updateWorldEntity(workshopId, entity("Gullhaven").ref, { say: SAID.Gullhaven }).entity.entry.say, SAID.Gullhaven);
});

await test("A WorldForge file carries it out and back, and only for an entry that has one.", () => {
  const file = exportWorldForge(workshopId);
  const out = Object.fromEntries(file.entities.map((row) => [row.name, row]));
  for (const [name, say] of Object.entries(SAID)) assert.equal(out[name].odmSay, say, name);
  assert.equal("odmSay" in out["Mira Fenn"], false);
  const copy = openAsWorkshop(JSON.stringify(file));
  for (const [name, say] of Object.entries(SAID)) assert.equal(entityIn(copy, name).entry.say, say, name);
  assert.equal(entityIn(copy, "The Xiulan").entry.say, "shoo-LAN", "an entry of the author's own type lost it");
  assert.equal("say" in entityIn(copy, "Mira Fenn").entry, false);
  // A second import of the same file: a line changed here is kept, and one
  // left alone takes the file's.
  updateWorldEntity(copy, entityIn(copy, "Gullhaven").ref, { say: "GULL-haven" });
  const later = { ...file, entities: file.entities.map((row) => (row.name === "The Saltcoats" ? { ...row, odmSay: "SALT-coats" } : row)) };
  const again = importWorldForge(copy, owner, later);
  assert.ok(!("error" in again), again.error);
  assert.equal(entityIn(copy, "Gullhaven").entry.say, "GULL-haven");
  assert.equal(entityIn(copy, "The Saltcoats").entry.say, "SALT-coats");
  assert.equal(entityIn(copy, "Ivo Brannock").entry.say, SAID["Ivo Brannock"]);
});

await test("A workshop bundle carries it.", () => {
  const out = exportWorkshopBundle(workshopId, { name: "The Saltmarch", blurb: "A drowned coast.", inspiredBy: "Original work" });
  assert.ok(!("error" in out), out.error);
  const read = readBundle(JSON.stringify(out.bundle));
  assert.ok(!("error" in read), read.error);
  const { workshopId: shared } = importWorkshopBundle(owner.id, read.bundle);
  for (const [name, say] of Object.entries(SAID)) assert.equal(entityIn(shared, name).entry.say, say, name);
});

await test("A lore entry made a god keeps how its name is said.", () => {
  const { doc } = worldView(workshopId);
  const deity = doc.types.find((type) => type.shelf === "lore" && type.name === "Deity") ?? doc.types.find((type) => type.id === "t_deity");
  const typeId = deity?.id ?? "t_deity";
  if (!deity) patchWorldDoc(workshopId, { types: [...doc.types, { id: "t_deity", name: "Deity", color: "#d08a3c", shelf: "lore", loreCategory: "religion", fields: [] }] });
  const lore = createWorldEntity(workshopId, { typeId, name: "Ysolde of the Shoals", text: "She keeps the drowned.", say: "ee-ZOLD" });
  assert.equal(lore.entity?.shelf, "lore", lore.error);
  const god = godFromLore(workshopId, lore.entity.ref);
  assert.equal(god.entity?.shelf, "faction", god.error);
  assert.equal(god.entity.entry.say, "ee-ZOLD");
});

// From here, a table: the workshop copied into a campaign.
const campaignId = world.campaignId;
const hero = world.addHero({ class: "fighter" });
const here = (name) => entityIn(campaignId, name);

await test("A table made from the workshop gets every entry's line on its own copies.", () => {
  const outcome = runContentImport({ sourceId: workshopId, campaignId, selection: ["npcs", "locations", "lore", "world"], houseRulesMode: "replace" });
  assert.ok(!("error" in outcome), outcome.error);
  for (const [name, say] of Object.entries(SAID)) {
    assert.ok(here(name) && here(name).id !== entity(name).id, `${name} did not travel as a copy`);
    assert.equal(here(name).entry.say, say, name);
  }
  assert.equal(saysOf(campaignId, "lore").get(here("The Brine Horn").id), SAID["The Brine Horn"]);
  assert.equal(saysOf(campaignId, "faction").get(here("The Saltcoats").id), SAID["The Saltcoats"]);
  assert.equal(saysOf("no-such-campaign", "lore").size, 0, "a campaign with no WorldForge has none");
});

await test("A player is sent it with a lore entry they may read, and with no name in a list.", () => {
  const horn = here("The Brine Horn");
  updateLoreEntry(horn.id, { visibility: "party" });
  const says = saysOnShelf(worldView(campaignId).doc.entries, "lore");
  const input = () => ({
    lore: listLoreEntries(campaignId).map((entry) => withSay(entry, says)),
    places: listLocations(campaignId).map((place) => ({ ...place, state: null })),
    factions: listFactions(campaignId),
    npcs: listNpcs(campaignId).map((npc) => ({ ...npc, metAt: "2026-01-01T00:00:00.000Z" })),
    secrets: [],
    atlas: { maps: [] },
    maps: 0,
  });
  const seen = playerWorld(input());
  assert.equal(seen.lore.entries.find((entry) => entry.id === horn.id).say, SAID["The Brine Horn"]);
  // Places, people and factions there are names in a list: no line beside them.
  const lists = JSON.stringify([seen.places, seen.people, seen.factions, seen.secrets]);
  assert.ok(seen.places.length && seen.people.length && seen.factions.length);
  for (const say of Object.values(SAID)) assert.equal(lists.includes(say), false, `${say} went out beside a name in a list`);
  for (const row of [...seen.places, ...seen.people, ...seen.factions]) assert.equal("say" in row, false);
  // An entry kept to the GM takes its line with it.
  updateLoreEntry(horn.id, { visibility: "dm" });
  assert.equal(JSON.stringify(playerWorld(input())).includes(SAID["The Brine Horn"]), false, "a GM-only entry's line reached a player");
  updateLoreEntry(horn.id, { visibility: "party" });
});

await test("The Codex gives it on a person's or a place's own page, to a player too, and not in its list.", () => {
  const ivo = here("Ivo Brannock");
  getDatabase().prepare(`UPDATE npcs SET heard_at = ? WHERE id = ?`).run(new Date().toISOString(), ivo.id);
  const player = { userId: hero.userId, steersStory: false, storyteller: false };
  const page = readCodexEntry(world.campaign(), player, "person", ivo.id);
  assert.equal(page?.say, SAID["Ivo Brannock"]);
  const list = readCodex(world.campaign(), player);
  assert.ok(list.entries.some((entry) => entry.id === ivo.id));
  assert.equal(JSON.stringify(list).includes(SAID["Ivo Brannock"]), false, "the Codex's list carries the line");
  const gm = { userId: world.owner.id, steersStory: true, storyteller: true };
  assert.equal(readCodexEntry(world.campaign(), gm, "place", here("Gullhaven").id)?.say, SAID.Gullhaven);
  const mira = here("Mira Fenn");
  assert.equal("say" in readCodexEntry(world.campaign(), gm, "person", mira.id), false);
});

await test("The storyteller is given it only with an entry given in full, with one rule, and nowhere else in the note.", () => {
  const quiet = worldForPrompt(campaignId);
  const count = (text, part) => text.split(part).length - 1;
  const all = (note) => [note.block, ...note.npcNotes.values()].join("\n");
  for (const say of Object.values(SAID)) assert.equal(all(quiet).includes(say), false, `${say} is in a note that gives no entry in full`);
  assert.equal(quiet.block.includes(SAY_RULE), false, "the rule is told with no line to go with it");
  const asked = worldForPrompt(campaignId, { text: "The party asks the ferryman about Gullhaven." });
  assert.match(asked.block, /- Gullhaven[^\n]*: said "GULL-hay-vun" \| /);
  assert.equal(count(asked.block, SAID.Gullhaven), 1, "the line is given more than once");
  assert.equal(count(asked.block, SAY_RULE), 1);
  assert.ok(asked.block.indexOf(SAY_RULE) > asked.block.indexOf("- Gullhaven"), "the rule comes after the entries it speaks of");
  assert.equal([...asked.npcNotes.values()].join("\n").includes("said \""), false, "a Cast member's line in the roster carries it");
  // Named beside an entry with none: that entry's line has none, and the
  // hidden truths and secrets below never carry one.
  const two = worldForPrompt(campaignId, { text: "Mira Fenn walks the wall at Gullhaven." });
  assert.equal(count(two.block, 'said "'), 2, "one for Gullhaven and one in the rule");
  const after = two.block.slice(two.block.indexOf(SAY_RULE) + SAY_RULE.length);
  assert.equal(after.includes('said "'), false);
  // No line anywhere, no rule: a world nobody wrote one for pays nothing.
  const plain = here("Mira Fenn");
  updateWorldEntity(campaignId, here("Gullhaven").ref, { say: "" });
  assert.equal(worldForPrompt(campaignId, { text: `${plain.name} walks the wall at Gullhaven.` }).block.includes(SAY_RULE), false);
  updateWorldEntity(campaignId, here("Gullhaven").ref, { say: SAID.Gullhaven });
  assert.ok(SAY_RULE.length <= 140, "the rule is one short line of a shared prompt window");
});

await test("Ask's card of an entry holds it, so how a name is said can be answered.", () => {
  const view = worldView(campaignId);
  const { passages } = askPassages(view.doc, view.entities, "How do you say Gullhaven?", "english");
  const card = passages.find((passage) => passage.part === "facts" && passage.name === "Gullhaven");
  assert.match(card.text, /The name is said "GULL-hay-vun"\./);
  const other = passages.find((passage) => passage.part === "facts" && passage.name === "Mira Fenn");
  assert.equal(other.text.includes("said"), false);
  for (const passage of passages.filter((row) => row.part !== "facts")) assert.equal(passage.text.includes(SAID.Gullhaven), false, `${passage.part} repeats it`);
});

await test("A connected agent's drafting tool sends it, and what it reads back has it.", () => {
  const tool = AUTHORING_TOOLS.find((entry) => entry.name === "odm_draft_world_entry");
  assert.equal(tool.properties.say.maxLength, SAY_MAX);
  const body = tool.body({ workshopId, name: "The Xiulan", say: "shoo-LAN", tags: [] });
  assert.equal(body.say, "shoo-LAN");
  assert.equal("say" in tool.body({ workshopId, name: "The Xiulan", tags: [] }), false);
  // odm_workshop_drafts answers with the world route's own entities.
  assert.equal(entity("The Xiulan").entry.say, "shoo-LAN");
});

await test("A host says it keeps the line, so an app on an older host leaves the input out.", () => {
  const source = fs.readFileSync(new URL("../src/lib/capabilities.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(source, /\n {2}entrySay: true,\n/);
});

finish();
