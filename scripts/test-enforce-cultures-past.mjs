// Cultures, the homeland and "formerly" in play (the factions design, step
// 5; ruled in the dev chat, 2026-12-29: "Culture: several, with one first",
// "Facts: worked out, with the optional homeland field", "History:
// 'Formerly', with optional years and a short note"), through the engine
// the way a table reaches it:
//   - a prepared fight of a group that says nothing of how it fights, and
//     serves nobody who does, is fought its first culture's way
//     (src/lib/dm/company-fill.ts fightSource);
//   - a tie that has ended is a tie to nobody: it passes no style down,
//     names no ruler and no culture, and the shelf's tree does not draw it;
//   - a Cast member's entry says whose subject they are, worked out from who
//     rules their homeland or the place they live in, and Ask and the
//     storyteller's search are told (src/lib/db/world-forge.ts);
//   - all of it comes through a WorldForge file, a campaign's copy, a
//     workshop bundle and a second import;
//   - a world with none of it plays exactly as it did.
// The storyteller gets no tool and no field for any of it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { read } from "./lib/table-reader.mjs";

const { test, finish } = suite("test-enforce-cultures-past");

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const encounters = await import("../src/lib/db/encounters.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { preparedFightsBlock } = await import("../src/lib/dm/prepared-encounter-tool.ts");
const { createWorldEntity, getWorldDoc, saveWorldDoc, updateWorldEntity, worldEntities, worldView } = await import("../src/lib/db/world-forge.ts");
const { fightSource, fillFromFaction } = await import("../src/lib/dm/company-fill.ts");
const { sideLeadWays } = await import("../src/lib/dm/lead-ways.ts");
const factions = await import("../src/lib/db/factions.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const { parseRef, readLink } = await import("../src/lib/worldforge/model.ts");
const { pastWords } = await import("../src/lib/worldforge/formerly.ts");
const { cultureTies } = await import("../src/lib/worldforge/culture-ties.ts");
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { applyWorldImport, exportWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { readWorldForge } = await import("../src/lib/worldforge/format.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { rulerReader } = await import("../src/lib/world/ruler.ts");
const { askPassages } = await import("../src/lib/worldforge/ask.ts");
const { handleSearchLore } = await import("../src/lib/dm/lore-search.ts");
const { turnPromptState } = await import("../src/lib/dm/turn-state.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { loadContext } = await import("../src/lib/dm/turn-context.ts");
const { renderVariantRules } = await import("../src/lib/dm/rules-logic.ts");

world.addHero({ name: "Kara", class: "fighter", level: 5, maxHp: 80 });

const made = (input, campaignId = world.campaignId) => {
  const out = createWorldEntity(campaignId, input);
  assert.ok(out.entity, out.error);
  return out.entity;
};
const CROWN_WAY = "Shield wall at the ford; the slingers work from the far bank.";
const FOLK_WAY = "They fight from boats and never leave the water.";
const FOLK_LEADS = { shows: "found", stands: "behind", falls: "break" };
const HILL_WAY = "Rocks from above, then a charge downhill.";

const crown = made({ typeId: "t_faction", name: "The River Crown", tagline: "It rules the river." });
const reed = made({ typeId: "t_faction", name: "The Reed Clan", tagline: "They hold the crossings." });
const ash = made({ typeId: "t_faction", name: "Ash Company", tagline: "Hired spears." });
// A god of the Factions shelf.
const tide = { ref: `faction:${factions.insertFaction(world.campaignId, { name: "The Tide", kind: "deity" }).id}` };
const folk = made({ typeId: "t_culture", name: "River Folk", text: "They live by the water.", tactics: FOLK_WAY, leadWays: FOLK_LEADS });
const hill = made({ typeId: "t_culture", name: "Hill Clans", text: "They keep to the heights.", tactics: HILL_WAY });
const quiet = made({ typeId: "t_culture", name: "Ashlanders", text: "They say little." });
const myth = made({ typeId: "t_history", name: "The Drowned Age", text: "When the river took the plain.", tactics: "Nobody reads this." });
const vessen = made({ typeId: "t_location", name: "Vessen" });
const orrin = made({ typeId: "t_location", name: "Orrin" });
const ford = made({ typeId: "t_location", name: "The Ford" });
const mira = made({ typeId: "t_character", name: "Mira", tagline: "A ferrywoman." });
const tam = made({ typeId: "t_character", name: "Tam", tagline: "A reed cutter." });

let count = 0;
const link = (from, to, label = "serves", extra = {}) => readLink({ id: `l_test_${(count += 1)}`, from: from.ref, to: to.ref, label, ...extra });
const culture = (from, to, extra = {}) => link(from, to, "culture is", extra);
const ties = (...links) => saveWorldDoc(world.campaignId, { ...getWorldDoc(world.campaignId), links });
const set = (entity, patch) => assert.ok(!updateWorldEntity(world.campaignId, entity.ref, patch).error);
const source = (entity) => fightSource(world.campaignId, entity.ref);
const idOf = (entity) => parseRef(entity.ref).id;
const tableOf = (entity, campaignId = world.campaignId) => worldEntities(campaignId).find((entry) => entry.ref === entity.ref).table;
const lives = (person, place) => assert.ok(npcs.setNpcPlace(idOf(person), { location: place ? place.name : "" }));

// ---- the fight: then the faction, then the culture -------------------------

await test("a group that says nothing, and serves nobody who does, fights its culture's way, under its own name", () => {
  ties();
  assert.equal(source(reed), null, "a group with no culture and no word is no source");
  ties(culture(reed, folk));
  assert.deepEqual(source(reed), { name: "The Reed Clan", tactics: FOLK_WAY, leadWays: FOLK_LEADS });
  assert.deepEqual(source(folk), { name: "River Folk", tactics: FOLK_WAY, leadWays: FOLK_LEADS }, "a fight that names the culture itself reads it as it always has");
});

await test("the group's own word, then the groups it serves, then the culture: the nearest that says each thing", () => {
  ties(culture(reed, folk), link(reed, crown));
  set(crown, { tactics: CROWN_WAY });
  assert.deepEqual(source(reed), { name: "The Reed Clan", tactics: CROWN_WAY, leadWays: FOLK_LEADS }, "the overlord's text, the culture's leading: one fact at a time");
  set(reed, { tactics: "Ambush from the reeds." });
  assert.equal(source(reed).tactics, "Ambush from the reeds.", "a group's own always wins");
  set(reed, { tactics: "" });
  set(crown, { tactics: "" });
  assert.equal(source(reed).tactics, FOLK_WAY);
});

await test("the nearest group in the line that names a culture gives it: the group's own before its overlord's", () => {
  ties(link(ash, reed), link(reed, crown), culture(crown, hill));
  assert.equal(source(ash).tactics, HILL_WAY, "two steps up");
  ties(link(ash, reed), link(reed, crown), culture(crown, hill), culture(reed, folk));
  assert.equal(source(ash).tactics, FOLK_WAY, "the nearer overlord's culture");
  ties(link(ash, reed), link(reed, crown), culture(crown, hill), culture(reed, folk), culture(ash, quiet));
  assert.equal(source(ash), null, "its own culture is the one read, and that one says nothing: no second culture is asked");
});

await test("of several cultures the first is read: the marked one, or with none marked the first by name", () => {
  ties(culture(reed, folk), culture(reed, hill));
  assert.equal(source(reed).tactics, HILL_WAY, "Hill Clans before River Folk");
  ties(culture(reed, hill), culture(reed, folk));
  assert.equal(source(reed).tactics, HILL_WAY, "the order of rows changed the answer");
  ties(culture(reed, folk, { first: true }), culture(reed, hill));
  assert.equal(source(reed).tactics, FOLK_WAY);
});

await test("a hidden culture tie counts as a known one does; a false belief, another wording, an entry filed elsewhere and a god's do not", () => {
  ties(culture(reed, folk, { veracity: "hidden" }));
  assert.equal(source(reed).tactics, FOLK_WAY);
  ties(culture(reed, folk, { veracity: "believed" }));
  assert.equal(source(reed), null, "a false belief");
  ties(link(reed, folk, "raised among"));
  assert.equal(source(reed), null, "an author's own words");
  ties(culture(reed, myth));
  assert.equal(source(reed), null, "a history entry is no culture, whatever it says of fighting");
  ties(culture(tide, folk), link(reed, tide));
  assert.equal(source(reed), null, "a god has no culture, and gives none to those who serve it");
  ties(culture(reed, folk, { veracity: "believed", first: true }), culture(reed, hill));
  assert.equal(source(reed).tactics, HILL_WAY, "a false belief marked first leads nothing");
});

await test("a culture deleted since is no culture: the next one answers", async () => {
  const gone = made({ typeId: "t_culture", name: "Aaa Lost Folk", text: "Gone.", tactics: "Nobody fights this way now." });
  ties(culture(reed, gone, { first: true }), culture(reed, folk));
  assert.equal(source(reed).tactics, "Nobody fights this way now.");
  const { deleteLoreEntry } = await import("../src/lib/db/lore.ts");
  deleteLoreEntry(idOf(gone));
  assert.equal(source(reed).tactics, FOLK_WAY);
});

await test("the usual company is not taken from a culture", () => {
  const raider = createHomebrewMonster(world.owner.id, draftFromCr("River Raider", 0.25), "");
  set(folk, { company: [{ ref: `homebrew:${raider.id}`, size: "few" }] });
  ties(culture(reed, folk));
  assert.ok(!("refused" in fillFromFaction(world.campaign(), folk.ref)), "the culture has a company to fill from");
  assert.deepEqual(fillFromFaction(world.campaign(), reed.ref), { refused: "none" }, "who a group brings is its own list");
});

const prepare = (ref) =>
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name: `Ford ${(count += 1)}`,
    enemies: [{ monster: "bandit-captain", count: 1 }, { monster: "bandit", count: 3 }],
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras: { source: ref },
    createdByUserId: world.owner.id,
  });

await test("a deployed fight of such a group is played and led its culture's way, and the storyteller's line names the group alone", async () => {
  ties(culture(reed, folk, { veracity: "hidden" }));
  await kit.endFight();
  const outcome = await deployTemplate(world.campaign(), world.owner.id, prepare(reed.ref));
  assert.ok(!("error" in outcome), JSON.stringify(outcome).slice(0, 300));
  assert.deepEqual(encounters.getEncounterSource(world.encounter().id), { name: "The Reed Clan", tactics: FOLK_WAY, leadWays: FOLK_LEADS });
  assert.deepEqual(sideLeadWays(world.encounter(), encounters.listEnemies(world.encounter().id)), FOLK_LEADS);
  const block = preparedFightsBlock(world.campaign());
  assert.ok(block.includes("How The Reed Clan fights") && block.includes(FOLK_WAY), block);
  assert.ok(!block.includes("River Folk"), "the line names the culture a hidden tie leads to");
  ties();
  assert.equal(encounters.getEncounterSource(world.encounter().id).tactics, FOLK_WAY, "a tie cut since does not change this fight");
  await kit.endFight();
});

// ---- formerly ---------------------------------------------------------------

const shelfFor = async (userId) => JSON.parse((await read(world, userId, "factions")).text);

await test("a tie that has ended passes nothing down, names no culture, and is not drawn in the Factions tree", async () => {
  set(crown, { tactics: CROWN_WAY });
  ties(link(reed, crown), culture(reed, folk));
  assert.equal(source(reed).tactics, CROWN_WAY);
  ties(link(reed, crown, pastWords("serves"), { past: { since: "1203", until: "1210", note: "Sold out at the ford." } }), culture(reed, folk));
  assert.equal(source(reed).tactics, FOLK_WAY, "the overlord it left passes nothing down");
  ties(link(reed, crown, "formerly serves"), link(reed, folk, "formerly culture is"));
  assert.equal(source(reed), null, "nor the culture it left");
  const shelf = await shelfFor(world.owner.id);
  assert.equal(shelf.tree.find((row) => row.id === idOf(reed)).depth, 0, "the tree drew a past tie");
  assert.deepEqual(shelf.factions.find((row) => row.id === idOf(reed)).ties, []);
  ties(link(reed, crown, "formerly serves"), link(reed, ash));
  assert.equal((await shelfFor(world.owner.id)).tree.find((row) => row.id === idOf(reed)).depth, 1, "it sits under the one it serves now");
  set(crown, { tactics: "" });
});

await test("a ruler who ruled once rules nobody: the place is nobody's, and its people nobody's subjects", () => {
  lives(mira, ford);
  ties(link(ford, crown, "ruled by"));
  assert.equal(rulerReader(world.campaignId)(idOf(ford))?.faction.name, "The River Crown");
  assert.equal(tableOf(mira).subjectOf, "The River Crown");
  ties(link(ford, crown, "formerly ruled by", { past: { until: "1210" } }));
  assert.equal(rulerReader(world.campaignId)(idOf(ford)), null);
  assert.equal("subjectOf" in tableOf(mira), false);
  assert.equal("ruledBy" in tableOf(ford), false);
});

await test("a past tie keeps its years and note in the document, and loses them when it is made live again", () => {
  ties(link(reed, crown, "formerly serves", { past: { since: "1203", until: "1210", note: "Sold out at the ford." } }));
  const kept = getWorldDoc(world.campaignId).links[0];
  assert.deepEqual(kept.past, { since: "1203", until: "1210", note: "Sold out at the ford." });
  saveWorldDoc(world.campaignId, { ...getWorldDoc(world.campaignId), links: [{ ...kept, label: "serves" }] });
  assert.equal("past" in getWorldDoc(world.campaignId).links[0], false);
});

// ---- homeland, and whose subject ------------------------------------------

await test("a Cast member is the subject of whoever rules where they live, and the entry says through which place", () => {
  lives(mira, ford);
  lives(tam, null);
  ties(link(ford, crown, "ruled by"));
  assert.deepEqual(
    Object.fromEntries(Object.entries(tableOf(mira)).filter(([key]) => key.startsWith("subject") || key.startsWith("homeland"))),
    { subjectOf: "The River Crown", subjectByHome: "The Ford" },
  );
  assert.equal("subjectOf" in tableOf(tam), false, "someone who lives nowhere is nobody's subject");
});

await test("a homeland overrides where they live; one nobody rules makes them nobody's subject", () => {
  ties(link(ford, crown, "ruled by"), link(orrin, reed, "ruled by"), link(mira, orrin, "homeland is"));
  const facts = tableOf(mira);
  assert.deepEqual([facts.homeland, facts.subjectOf, facts.subjectByHomeland, "subjectByHome" in facts], ["Orrin", "The Reed Clan", "Orrin", false]);
  ties(link(ford, crown, "ruled by"), link(mira, vessen, "homeland is"));
  const exile = tableOf(mira);
  assert.equal(exile.homeland, "Vessen");
  assert.equal("subjectOf" in exile, false, "a refugee is not the subject of the land that took them in");
  ties(link(ford, crown, "ruled by"), link(mira, orrin, "homeland is", { veracity: "believed" }));
  assert.deepEqual([tableOf(mira).homeland, tableOf(mira).subjectOf], [undefined, "The River Crown"], "a false belief names no homeland");
  ties(link(ford, crown, "ruled by"), link(mira, orrin, "formerly homeland is"));
  assert.deepEqual([tableOf(mira).homeland, tableOf(mira).subjectOf], [undefined, "The River Crown"], "nor does a homeland left behind");
});

await test("a homeland the world does not know of, and a ruler it has not heard of, are marked as secrets", () => {
  ties(link(orrin, reed, "ruled by"), link(mira, orrin, "homeland is", { veracity: "hidden" }));
  const hidden = tableOf(mira);
  assert.deepEqual([hidden.homeland, hidden.homelandSecret, hidden.subjectOf, hidden.subjectSecret], ["Orrin", true, "The Reed Clan", true]);
  ties(link(ford, crown, "ruled by", { veracity: "hidden" }));
  assert.equal(tableOf(mira).subjectSecret, true, "a ruler by a hidden tie");
  ties(link(ford, crown, "ruled by"));
  assert.equal("subjectSecret" in tableOf(mira), false);
  factions.updateFaction(idOf(crown), { hidden: true });
  assert.equal(tableOf(mira).subjectSecret, true, "a ruler the party has not heard of");
  factions.updateFaction(idOf(crown), { hidden: false });
});

await test("Ask and search_lore tell cultures, homeland and whose subject; what the world does not know goes to the storyteller as a secret", async () => {
  const card = (name) => {
    const { doc, entities } = worldView(world.campaignId);
    return askPassages(doc, entities, `Where is ${name} from?`, "english").passages.find((passage) => passage.name === name && passage.part === "facts").text;
  };
  const found = async (query) => JSON.stringify(await handleSearchLore(world.campaignId, JSON.stringify({ query })));
  ties(
    link(ford, crown, "ruled by"),
    culture(mira, folk, { first: true }),
    culture(mira, hill),
    culture(reed, hill),
    link(reed, crown, "formerly serves", { past: { since: "1203", until: "1210", note: "Sold out at the ford." } }),
  );
  assert.match(card("Mira"), /A subject of The River Crown, who rules The Ford, where they live\./);
  assert.match(card("Mira"), /culture is River Folk \(first\), Hill Clans/);
  assert.match(card("The Reed Clan"), /formerly serves The River Crown \(1203 to 1210; Sold out at the ford\.\)/);
  assert.match(await found("Mira"), /Cultures: River Folk \(first\), Hill Clans\. A subject of The River Crown, who rules The Ford, where they live\./);
  assert.match(await found("The Reed Clan"), /Culture: Hill Clans\./);
  assert.doesNotMatch(await found("Tam"), /Cultures?: |Homeland: |A subject of/, "someone with none of it is told as before");
  ties(link(orrin, reed, "ruled by"), link(mira, orrin, "homeland is", { veracity: "hidden" }), culture(mira, folk, { veracity: "hidden" }));
  const secret = await found("Mira");
  assert.match(secret, /\(secretly: Culture: River Folk\.\)/);
  assert.match(secret, /\(secretly: Homeland: Orrin\.\)/);
  assert.match(secret, /\(secretly: A subject of The Reed Clan, who rules their homeland, Orrin\.\)/);
  ties(link(orrin, reed, "ruled by"), link(mira, orrin, "homeland is"));
  assert.match(await found("Mira"), /Homeland: Orrin\. A subject of The Reed Clan, who rules their homeland, Orrin\./);
  assert.match(card("Mira"), /A subject of The Reed Clan, who rules their homeland, Orrin\./);
});

await test("a culture whose entry is the GM's alone, and a homeland or home kept from the players, go to the storyteller as secrets", async () => {
  const { updateLoreEntry } = await import("../src/lib/db/lore.ts");
  const { setLocationHidden } = await import("../src/lib/db/locations.ts");
  const found = async () => (await handleSearchLore(world.campaignId, JSON.stringify({ query: "Mira" }))).results.find((row) => row.source === "worldforge" && row.ref.includes("Mira")).text;
  ties(link(orrin, reed, "ruled by"), link(ford, reed, "ruled by"), link(mira, orrin, "homeland is"), culture(mira, folk), culture(mira, hill));
  assert.match(await found(), /Cultures: Hill Clans \(first\), River Folk\. Homeland: Orrin\. A subject of The Reed Clan, who rules their homeland, Orrin\./);
  updateLoreEntry(idOf(folk), { visibility: "dm" });
  setLocationHidden(world.campaignId, idOf(orrin), true);
  assert.match(await found(), /Culture: Hill Clans \(first\)\. \(secretly: Culture: River Folk\.\) \(secretly: Homeland: Orrin\.\) \(secretly: A subject of The Reed Clan, who rules their homeland, Orrin\.\)/);
  updateLoreEntry(idOf(folk), { visibility: "party" });
  setLocationHidden(world.campaignId, idOf(orrin), false);
  setLocationHidden(world.campaignId, idOf(ford), true);
  ties(link(ford, reed, "ruled by"));
  assert.match(await found(), /\(secretly: A subject of The Reed Clan, who rules The Ford, where they live\.\)/);
  setLocationHidden(world.campaignId, idOf(ford), false);
});

await test("a homeland the world no longer holds to is told to nobody at the table, nor whose subject it made them", async () => {
  const found = async () => JSON.stringify((await handleSearchLore(world.campaignId, JSON.stringify({ query: "Mira" }))).results);
  ties(link(orrin, reed, "ruled by"), link(mira, orrin, "homeland is"));
  assert.match(await found(), /Homeland: Orrin\. A subject of The Reed Clan/);
  set(orrin, { canon: "retired" });
  assert.doesNotMatch(await found(), /Homeland: |A subject of/);
  set(orrin, { canon: "canon" });
});

// A tracked Cast member's line has always carried up to four of their ties,
// in the links' own words (src/lib/dm/world-prompt.ts). The new words ride
// there as any link does, within that cap; nothing else is added.
await test("the standing prompt gains no new part: a Cast member's culture and homeland are among their ties as any link is, a past tie reads \"formerly\", and nothing is said of subjects, groups' cultures or a past tie's note", async () => {
  ties(
    link(ford, crown, "ruled by"),
    culture(mira, folk),
    culture(reed, hill),
    link(mira, orrin, "homeland is"),
    link(reed, crown, "formerly serves", { past: { note: "Sold out at the ford." } }),
  );
  const campaign = world.campaign();
  const retrieval = { variantRulesBlock: renderVariantRules(campaign.gameSettings.variantRules, campaign.gameSettings.levelUp), houseRulesBlock: "", loreBlock: "" };
  const said = {
      oocOnly: false,
      toolTokens: 0,
      retrieval,
      standingRetrieval: retrieval,
      encounter: null,
      ruleContext: null,
      steadyRules: false,
      regionalAway: new Set(),
      factCue: "",
      conversation: null,
      directorBlock: "",
      directorNotes: [],
      pendingPlayerWhispers: [],
      leavingNotes: [],
  };
  const state = JSON.stringify(turnPromptState(campaign, [], loadContext(campaign), said));
  assert.ok(state.includes("The Reed Clan"), "the state this reads names the groups at all");
  assert.ok(state.includes("culture is River Folk; homeland is Orrin"), "a Cast member's ties are told in the links' own words");
  for (const words of ["subject of", "Sold out at the ford", "Hill Clans", "formerly serves", "(first)"]) {
    assert.ok(!state.toLowerCase().includes(words.toLowerCase()), `the standing prompt says "${words}"`);
  }
  ties(link(mira, reed, "formerly member of", { past: { until: "1210", note: "Cast out." } }), link(mira, crown, "serves"));
  const later = JSON.stringify(turnPromptState(campaign, [], loadContext(campaign), said));
  assert.ok(later.includes("serves The River Crown; formerly member of The Reed Clan"), "a past tie is told as past, after the live one");
  assert.ok(!later.includes("Cast out"));
  // Four ties fit on the line: a long past never takes the place of today's.
  ties(...[crown, reed, ash, tide].map((group) => link(mira, group, "formerly serves")), link(mira, reed, "member of"));
  const long = JSON.stringify(turnPromptState(campaign, [], loadContext(campaign), said));
  assert.ok(long.includes("member of The Reed Clan; formerly serves The River Crown; formerly serves The Reed Clan; formerly serves Ash Company"), "four lords she left pushed out the clan she is of");
});

// ---- travel -----------------------------------------------------------------

// What a world says of the three, by name, so two tables can be compared.
function said(campaignId) {
  const { doc, entities } = worldView(campaignId);
  const names = new Map(entities.map((entity) => [entity.ref, entity.name]));
  const ref = (name) => entities.find((entity) => entity.name === name)?.ref ?? "";
  const cultures = new Set(entities.filter((entity) => entity.shelf === "lore" && entity.table.category === "culture").map((entity) => entity.ref));
  const of = (name) => cultureTies(doc.links, ref(name), (other) => names.get(other) ?? "", (other) => cultures.has(other)).map((tie) => `${names.get(tie.to)}${tie.first ? " first" : ""}${tie.hidden ? " hidden" : ""}`);
  const past = doc.links.filter((entry) => entry.label.startsWith("formerly ")).map((entry) => `${names.get(entry.from)} ${entry.label} ${names.get(entry.to)} ${JSON.stringify(entry.past ?? null)}`).sort();
  return { mira: of("Mira"), reed: of("The Reed Clan"), homeland: entities.find((entity) => entity.name === "Mira")?.table.homeland ?? null, fights: fightSource(campaignId, ref("The Reed Clan"))?.tactics ?? null, past };
}
const TRAVELLED = {
  mira: ["River Folk first", "Hill Clans hidden"],
  reed: ["Hill Clans first", "River Folk"],
  homeland: "Orrin",
  fights: HILL_WAY,
  past: ['The Reed Clan formerly member of Ash Company null', 'The Reed Clan formerly serves The River Crown {"since":"1203","until":"1210","note":"Sold out at the ford."}'],
};
const travelling = () =>
  ties(
    culture(mira, hill, { veracity: "hidden" }),
    culture(mira, folk, { first: true }),
    culture(reed, folk),
    culture(reed, hill),
    link(mira, orrin, "homeland is"),
    link(reed, crown, "formerly serves", { past: { since: "1203", until: "1210", note: "Sold out at the ford." } }),
    link(reed, ash, "formerly member of"),
  );

await test("cultures with their first, the homeland and past ties with their years come through a WorldForge file and a campaign's copy", () => {
  travelling();
  assert.deepEqual(said(world.campaignId), TRAVELLED);
  const before = { entries: Object.keys(getWorldDoc(world.campaignId).entries).length, members: worldView(world.campaignId).entities.length };
  const file = JSON.parse(JSON.stringify(exportWorldForge(world.campaignId)));
  const parsed = readWorldForge(file);
  assert.ok(!("error" in parsed), parsed.error);
  const shop = createWorkshop(world.owner.id, { title: "File back" }).id;
  assert.ok(!("error" in applyWorldImport(shop, { id: world.owner.id }, parsed)));
  assert.deepEqual(said(shop), TRAVELLED, "through a file");
  const copy = cloneCampaign(world.owner.id, world.campaignId);
  assert.ok(copy && !("error" in copy), JSON.stringify(copy).slice(0, 200));
  const copyId = copy.id ?? copy.campaign?.id ?? copy.campaignId;
  assert.deepEqual(said(copyId), TRAVELLED, "through a campaign's copy");
  // The copy is its own: a tie ended there is still live here.
  saveWorldDoc(copyId, { ...getWorldDoc(copyId), links: [] });
  assert.deepEqual(said(world.campaignId), TRAVELLED);
  assert.deepEqual({ entries: Object.keys(getWorldDoc(world.campaignId).entries).length, members: worldView(world.campaignId).entities.length }, before, "the world lost or gained an entry");
});

await test("and through a workshop bundle, and into a campaign made from the world, where a second import brings a year changed at the source", () => {
  const shop = createWorkshop(world.owner.id, { title: "The river lands" }).id;
  const at = (input) => made(input, shop);
  const [sCrown, sReed, sAsh] = [at({ typeId: "t_faction", name: "The River Crown" }), at({ typeId: "t_faction", name: "The Reed Clan" }), at({ typeId: "t_faction", name: "Ash Company" })];
  const [sFolk, sHill] = [at({ typeId: "t_culture", name: "River Folk", text: "By the water.", tactics: FOLK_WAY }), at({ typeId: "t_culture", name: "Hill Clans", text: "On the heights.", tactics: HILL_WAY })];
  const sOrrin = at({ typeId: "t_location", name: "Orrin" });
  const sMira = at({ typeId: "t_character", name: "Mira" });
  const shopLinks = (until) => [
    readLink({ id: "s1", from: sMira.ref, to: sHill.ref, label: "culture is", veracity: "hidden" }),
    readLink({ id: "s2", from: sMira.ref, to: sFolk.ref, label: "culture is", first: true }),
    readLink({ id: "s3", from: sReed.ref, to: sFolk.ref, label: "culture is" }),
    readLink({ id: "s4", from: sReed.ref, to: sHill.ref, label: "culture is" }),
    readLink({ id: "s5", from: sMira.ref, to: sOrrin.ref, label: "homeland is" }),
    readLink({ id: "s6", from: sReed.ref, to: sCrown.ref, label: "formerly serves", past: { since: "1203", until, note: "Sold out at the ford." } }),
    readLink({ id: "s7", from: sReed.ref, to: sAsh.ref, label: "formerly member of" }),
  ];
  saveWorldDoc(shop, { ...getWorldDoc(shop), links: shopLinks("1210") });
  assert.deepEqual(said(shop), TRAVELLED);

  const out = exportWorkshopBundle(shop, { name: "The river lands", blurb: "Two peoples.", inspiredBy: "Original work" });
  assert.ok(out.bundle, out.error);
  const bundle = readBundle(JSON.stringify(out.bundle));
  assert.ok(!("error" in bundle), bundle.error);
  const landed = importWorkshopBundle(world.owner.id, bundle.bundle);
  assert.ok(landed.workshopId, landed.error);
  assert.deepEqual(said(landed.workshopId), TRAVELLED, "through a bundle");

  const table = createCampaign(world.owner.id, { title: "The river war", description: "", theme: "", maxPlayers: 4, startingLevel: 3, difficulty: "normal" }).id;
  const selection = ["locations", "lore", "factions", "npcs", "world"];
  const first = runContentImport({ sourceId: shop, campaignId: table, selection, houseRulesMode: "replace" });
  assert.ok(!("error" in first), first.error);
  assert.deepEqual(said(table), TRAVELLED, "into a campaign");
  // The source ends the tie a year later; nobody touched it here.
  saveWorldDoc(shop, { ...getWorldDoc(shop), links: shopLinks("1211") });
  const second = runContentImport({ sourceId: shop, campaignId: table, selection, houseRulesMode: "replace" });
  assert.ok(!("error" in second), second.error);
  assert.ok(said(table).past.some((line) => line.includes('"until":"1211"')), JSON.stringify(said(table).past));
  assert.deepEqual(said(shop).past[1], 'The Reed Clan formerly serves The River Crown {"since":"1203","until":"1211","note":"Sold out at the ford."}');
});

// A file keeps no id for a link, and the one made for it was cut before its
// words: of two links between the same two entries only the first came back.
await test("every tie between the same two entries comes through a file: a membership held twice, and a former lord who is an enemy now", () => {
  const twice = [
    link(mira, reed, "formerly member of", { rank: "Page", past: { since: "1203", until: "1210" } }),
    link(mira, reed, "formerly member of", { rank: "Warden", past: { since: "1230", until: "1240" } }),
    link(reed, crown, "formerly serves", { past: { until: "1210" } }),
    link(reed, crown, "enemy of", { veracity: "hidden" }),
    link(tam, reed, "member of"),
  ];
  ties(...twice);
  const file = () => readWorldForge(JSON.parse(JSON.stringify(exportWorldForge(world.campaignId))));
  const ofShop = (id) => {
    const { doc, entities } = worldView(id);
    const names = new Map(entities.map((entity) => [entity.ref, entity.name]));
    return doc.links.map((entry) => `${names.get(entry.from)} ${entry.label} ${names.get(entry.to)} ${entry.rank} ${entry.past?.until ?? ""} ${entry.veracity}`).sort();
  };
  const shop = createWorkshop(world.owner.id, { title: "Held twice" }).id;
  applyWorldImport(shop, { id: world.owner.id }, file());
  assert.deepEqual(ofShop(shop), ofShop(world.campaignId));
  assert.equal(ofShop(shop).length, 5);
  const again = applyWorldImport(shop, { id: world.owner.id }, file());
  assert.deepEqual([again.links, again.linksUpdated, again.linksRemoved, again.conflicts], [0, 0, 0, []], "a second import of the same file changes nothing");
});

await test("a second tie written at the source later finds the first one again: an edit made here and what the party has learned stay on the link they were made on", () => {
  const file = () => readWorldForge(JSON.parse(JSON.stringify(exportWorldForge(world.campaignId))));
  const shop = createWorkshop(world.owner.id, { title: "Grown since" }).id;
  ties(link(reed, crown), link(tam, crown, "serves"));
  applyWorldImport(shop, { id: world.owner.id }, file());
  // The party learns one, and the author ends the other here.
  const doc = getWorldDoc(shop);
  const names = new Map(worldEntities(shop).map((entity) => [entity.ref, entity.name]));
  const byName = (name) => doc.links.find((entry) => names.get(entry.from) === name);
  byName("The Reed Clan").partyKnows = true;
  byName("Tam").label = "formerly serves";
  saveWorldDoc(shop, doc);
  ties(link(reed, crown), link(reed, crown, "enemy of", { veracity: "hidden" }), link(tam, crown, "serves"), link(tam, crown, "fears"));
  const out = applyWorldImport(shop, { id: world.owner.id }, file());
  assert.deepEqual([out.links, out.linksRemoved, out.conflicts], [2, 0, []]);
  assert.deepEqual(
    getWorldDoc(shop).links.map((entry) => `${names.get(entry.from)} ${entry.label}${entry.partyKnows ? ", known" : ""}`).sort(),
    ["Tam fears", "Tam formerly serves", "The Reed Clan enemy of", "The Reed Clan serves, known"],
  );
});

// ---- a world with none of it ------------------------------------------------

await test("a world with no culture tie, no homeland, no past tie and no ruler reads as it did: no new fact on any entry, no new word in a search", async () => {
  set(crown, { tactics: CROWN_WAY });
  ties(link(reed, crown), link(mira, reed, "member of", { rank: "Ferrywoman" }), link(mira, ford, "lives in"));
  assert.deepEqual(source(reed), { name: "The Reed Clan", tactics: CROWN_WAY }, "inherited as step 1 left it");
  for (const entity of worldEntities(world.campaignId)) {
    for (const key of ["homeland", "homelandSecret", "subjectOf", "subjectByHome", "subjectByHomeland", "subjectSecret"]) {
      assert.equal(key in entity.table, false, `${entity.name} gained "${key}"`);
    }
  }
  for (const stored of getWorldDoc(world.campaignId).links) {
    assert.deepEqual(Object.keys(stored).sort(), ["from", "id", "label", "oneway", "rank", "to", "veracity"], "a link gained a field");
  }
  const found = JSON.stringify(await handleSearchLore(world.campaignId, JSON.stringify({ query: "Mira" })));
  assert.doesNotMatch(found, /Cultures?: |Homeland: |A subject of/);
  set(crown, { tactics: "" });
});

await finish();
