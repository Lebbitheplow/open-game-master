// The ties between groups in play (the factions design, step 1; ruled in the
// dev chat, 2026-12-29: "Fighting style is inherited, and a group's own
// always wins"). A group with no word of its own on how it fights, or on how
// its sides are led, takes it from the group it serves first, up the chain
// (src/lib/worldforge/group-ties.ts, src/lib/dm/company-fill.ts fightSource).
// The Factions shelf reads the same ties as a tree, cut for each reader
// (src/app/api/campaigns/[campaignId]/factions/route.ts). The storyteller
// gets no tool and no field for any of it: the one line a fight's faction
// already had, under the fight's own faction's name.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { read } from "./lib/table-reader.mjs";

const { test, finish } = suite("test-enforce-group-ties");

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const encounters = await import("../src/lib/db/encounters.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { preparedFightsBlock } = await import("../src/lib/dm/prepared-encounter-tool.ts");
const { createWorldEntity, getWorldDoc, saveWorldDoc, updateWorldEntity, worldView } = await import("../src/lib/db/world-forge.ts");
const { fightSource, fillFromFaction } = await import("../src/lib/dm/company-fill.ts");
const { sideLeadWays } = await import("../src/lib/dm/lead-ways.ts");
const { deleteFaction, insertFaction, updateFaction } = await import("../src/lib/db/factions.ts");
const { parseRef, readEntry, readLink, refOf } = await import("../src/lib/worldforge/model.ts");
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { servesFirst } = await import("../src/lib/worldforge/group-ties.ts");
const { applyWorldImport, exportWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { readWorldForge } = await import("../src/lib/worldforge/format.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");

world.addHero({ name: "Kara", class: "fighter", level: 5, maxHp: 80 });
const bo = world.addHero({ name: "Bo", class: "fighter", level: 5, maxHp: 80, user: world.addUser("Bo") });

const made = (input) => {
  const out = createWorldEntity(world.campaignId, input);
  assert.ok(out.entity, out.error);
  return out.entity;
};
const CROWN_WAY = "Shield wall at the ford; the slingers work from the far bank.";
const CROWN_LEADS = { shows: "plain", stands: "front", falls: "hold" };
const crown = made({ typeId: "t_faction", name: "The River Crown", tagline: "It rules the river.", tactics: CROWN_WAY, leadWays: CROWN_LEADS });
const reed = made({ typeId: "t_faction", name: "The Reed Clan", tagline: "They hold the crossings." });
const ash = made({ typeId: "t_faction", name: "Ash Company", tagline: "Hired spears." });
const league = made({ typeId: "t_faction", name: "The Ford League", tagline: "Towns that trade.", tactics: "Pay someone else to fight." });
const folk = made({ typeId: "t_culture", name: "River Folk", text: "They live by the water." });

let count = 0;
const link = (from, to, label = "serves", extra = {}) => readLink({ id: `l_test_${(count += 1)}`, from: from.ref, to: to.ref, label, ...extra });
const ties = (...links) => saveWorldDoc(world.campaignId, { ...getWorldDoc(world.campaignId), links });
const set = (entity, patch) => assert.ok(!updateWorldEntity(world.campaignId, entity.ref, patch).error);
const source = (entity) => fightSource(world.campaignId, entity.ref);
const factionId = (entity) => parseRef(entity.ref).id;

await test("a group with no word of its own fights as the group it serves does, under its own name", () => {
  ties();
  assert.equal(source(reed), null, "an independent group that says nothing is no source");
  ties(link(reed, crown));
  assert.deepEqual(source(reed), { name: "The Reed Clan", tactics: CROWN_WAY, leadWays: CROWN_LEADS });
  assert.deepEqual(source(crown), { name: "The River Crown", tactics: CROWN_WAY, leadWays: CROWN_LEADS }, "serving is not returned");
});

await test("a group's own always wins, one fact at a time", () => {
  ties(link(reed, crown));
  set(reed, { tactics: "Ambush from the reeds." });
  assert.deepEqual(source(reed), { name: "The Reed Clan", tactics: "Ambush from the reeds.", leadWays: CROWN_LEADS }, "its own way of fighting, the crown's way of being led");
  set(reed, { tactics: "", leadWays: { falls: "next" } });
  assert.deepEqual(source(reed), { name: "The Reed Clan", tactics: CROWN_WAY, leadWays: { shows: "plain", stands: "front", falls: "next" } }, "its own answer, and the crown's for the two it left as usual");
  set(reed, { leadWays: {} });
});

await test("up the chain, the nearest that says it", () => {
  ties(link(ash, reed), link(reed, crown));
  assert.deepEqual(source(ash), { name: "Ash Company", tactics: CROWN_WAY, leadWays: CROWN_LEADS }, "two steps up");
  set(reed, { tactics: "Ambush from the reeds." });
  assert.equal(source(ash).tactics, "Ambush from the reeds.");
  assert.deepEqual(source(ash).leadWays, CROWN_LEADS);
  set(reed, { tactics: "" });
});

await test("serves first: the marked one, or with none marked the first by name; the others pass nothing down", () => {
  ties(link(reed, league), link(reed, crown));
  assert.equal(source(reed).tactics, "Pay someone else to fight.", "The Ford League comes before The River Crown");
  assert.equal(source(reed).leadWays, undefined, "nothing comes from a group it does not serve first");
  ties(link(reed, league), link(reed, crown, "serves", { first: true }));
  assert.equal(source(reed).tactics, CROWN_WAY);
});

await test("a membership, a false belief and every other wording pass nothing down", () => {
  for (const tie of [link(reed, crown, "member of"), link(reed, crown, "serves", { veracity: "believed" }), link(reed, crown, "vassal of"), link(reed, crown, "reports to"), link(reed, crown, "allied with"), link(crown, reed, "liege of")]) {
    ties(tie);
    assert.equal(source(reed), null, `"${tie.label}" (${tie.veracity}) passed a fighting style down`);
  }
});

await test("a hidden tie passes it down as a known one does, and so does a group the party has not heard of, and a fallen one", () => {
  ties(link(reed, crown, "serves", { veracity: "hidden" }));
  assert.equal(source(reed).tactics, CROWN_WAY);
  updateFaction(factionId(crown), { hidden: true });
  assert.equal(source(reed).tactics, CROWN_WAY, "an unheard overlord");
  updateFaction(factionId(crown), { hidden: false, power: 0 });
  assert.equal(source(reed).tactics, CROWN_WAY, "a custom outlives the fall of the group that set it");
  updateFaction(factionId(crown), { power: 3 });
});

await test("a loop ends, and a god in the chain gives nothing and is passed through", () => {
  ties(link(reed, ash), link(ash, reed));
  assert.equal(source(reed), null, "two groups with nothing to say, serving each other");
  set(ash, { tactics: "Spears forward." });
  assert.equal(source(reed).tactics, "Spears forward.");
  set(ash, { tactics: "" });
  // A god of the Factions shelf, with words on its page that are not read.
  const god = { ref: refOf("faction", insertFaction(world.campaignId, { name: "The Drowned Mother", kind: "deity" }).id) };
  const doc = getWorldDoc(world.campaignId);
  saveWorldDoc(world.campaignId, { ...doc, entries: { ...doc.entries, [god.ref]: { ...readEntry({}), tactics: "Drown them." } } });
  ties(link(reed, god), link(god, crown));
  assert.equal(source(reed).tactics, CROWN_WAY, "the chain did not go on past a god");
  assert.equal(source(god), null, "a god is still no fight's source");
});

await test("a group deleted since is no overlord: the next one it serves passes its way down, as the shelf's tree has it", () => {
  const gone = made({ typeId: "t_faction", name: "A Fallen House", tagline: "Gone.", tactics: "Fall back to the keep." });
  ties(link(reed, gone, "serves", { first: true }), link(reed, crown));
  assert.equal(source(reed).tactics, "Fall back to the keep.");
  deleteFaction(factionId(gone));
  assert.equal(source(reed)?.tactics, CROWN_WAY);
});

await test("a culture serves nobody, and the usual company is not inherited", () => {
  ties(readLink({ id: "l_c", from: folk.ref, to: crown.ref, label: "serves" }), link(reed, crown));
  assert.equal(source(folk), null);
  const raider = createHomebrewMonster(world.owner.id, draftFromCr("Crown Spear", 0.25), "");
  set(crown, { company: [{ ref: `homebrew:${raider.id}`, size: "few" }] });
  assert.ok(!("refused" in fillFromFaction(world.campaign(), crown.ref)), "the crown has a company to fill from");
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

await test("a deployed fight of the vassal is played and led the overlord's way, and the storyteller's line names the vassal alone", async () => {
  ties(link(reed, crown, "serves", { veracity: "hidden" }));
  await kit.endFight();
  const outcome = await deployTemplate(world.campaign(), world.owner.id, prepare(reed.ref));
  assert.ok(!("error" in outcome), JSON.stringify(outcome).slice(0, 300));
  assert.deepEqual(encounters.getEncounterSource(world.encounter().id), { name: "The Reed Clan", tactics: CROWN_WAY, leadWays: CROWN_LEADS });
  assert.deepEqual(sideLeadWays(world.encounter(), encounters.listEnemies(world.encounter().id)), CROWN_LEADS);
  const block = preparedFightsBlock(world.campaign());
  assert.ok(block.includes(`How The Reed Clan fights`) && block.includes(CROWN_WAY), block);
  assert.ok(!block.includes("River Crown"), "the line names the hidden overlord");
  ties();
  assert.equal(source(reed), null);
  assert.equal(encounters.getEncounterSource(world.encounter().id).tactics, CROWN_WAY, "a tie cut since does not change this fight");
  await kit.endFight();
});

const shelfFor = async (userId) => JSON.parse((await read(world, userId, "factions")).text);
const row = (answer, entity) => answer.factions.find((faction) => faction.id === factionId(entity));
const depth = (answer, entity) => answer.tree.find((entry) => entry.id === factionId(entity))?.depth;

await test("the shelf for whoever steers the story: the tree by who serves whom, every tie on its card", async () => {
  ties(link(reed, crown, "serves", { veracity: "hidden" }), link(ash, reed), link(reed, league, "member of", { rank: "Second Seat" }));
  const answer = await shelfFor(world.owner.id);
  assert.deepEqual([crown, reed, ash, league].map((entity) => depth(answer, entity)), [0, 1, 2, 0]);
  assert.deepEqual(row(answer, reed).ties, [
    { kind: "serves", id: factionId(crown), name: "The River Crown", first: true, rank: "", hidden: true },
    { kind: "member", id: factionId(league), name: "The Ford League", first: false, rank: "Second Seat" },
  ]);
  assert.equal(row(answer, reed).type, "Faction", "the type its entry is filed under, for the filter");
});

await test("the shelf for a player: a tie the party has not learned is nowhere in the answer, and its group sits on top as an independent one does", async () => {
  ties();
  const bare = await shelfFor(bo.userId);
  assert.ok(bare.factions.length >= 4 && bare.tree.every((entry) => entry.depth === 0));
  assert.ok(bare.factions.every((faction) => faction.ties.length === 0 && !("type" in faction)));
  // Hidden, though marked as known to them; common knowledge that nobody
  // marked; and a false belief they hold.
  ties(link(reed, crown, "serves", { veracity: "hidden", partyKnows: true }), link(ash, reed), link(ash, league, "serves", { veracity: "believed", partyKnows: true }));
  assert.deepEqual(await shelfFor(bo.userId), bare, "the answer is not the one a world without those ties gives");
  ties(link(ash, reed, "serves", { partyKnows: true }), link(reed, league, "member of", { partyKnows: true, rank: "Second Seat" }));
  const told = await shelfFor(bo.userId);
  assert.equal(depth(told, ash), 1);
  assert.deepEqual(row(told, ash).ties, [{ kind: "serves", id: factionId(reed), name: "The Reed Clan", first: true, rank: "" }]);
  assert.deepEqual(row(told, reed).ties, [{ kind: "member", id: factionId(league), name: "The Ford League", first: false, rank: "Second Seat" }]);
  // The Reed Clan is one they have not heard of: its tie goes with it.
  updateFaction(factionId(reed), { hidden: true });
  const unheard = await shelfFor(bo.userId);
  assert.equal(row(unheard, reed), undefined);
  assert.deepEqual([depth(unheard, ash), row(unheard, ash).ties], [0, []]);
  assert.ok(!JSON.stringify(unheard).includes("Reed Clan"));
  updateFaction(factionId(reed), { hidden: false });
});

await test("a loop on the shelf: both show once, the first by name on top", async () => {
  ties(link(reed, crown), link(crown, reed));
  const answer = await shelfFor(world.owner.id);
  assert.deepEqual([depth(answer, reed), depth(answer, crown)], [0, 1], "The Reed Clan comes before The River Crown");
  assert.equal(answer.tree.length, new Set(answer.tree.map((entry) => entry.id)).size);
  assert.equal(answer.tree.length, answer.factions.length);
});

const firstIn = (campaignId, name) => {
  const { doc, entities } = worldView(campaignId);
  const named = (ref) => entities.find((entity) => entity.ref === ref)?.name ?? "";
  const ref = entities.find((entity) => entity.name === name)?.ref;
  return named(servesFirst(doc.links, ref, named));
};

await test("the ties and which is first come through a WorldForge file and a campaign's copy, marked or not", () => {
  // The Reed Clan's first is marked (the crown, though the league is first
  // by name); Ash Company's is not (the league, before the crown, by name).
  ties(link(reed, league), link(reed, crown, "serves", { first: true }), link(ash, crown), link(ash, league), link(ash, reed, "member of", { rank: "Hired" }));
  assert.deepEqual([firstIn(world.campaignId, "The Reed Clan"), firstIn(world.campaignId, "Ash Company")], ["The River Crown", "The Ford League"]);
  const before = { entries: Object.keys(getWorldDoc(world.campaignId).entries).length, members: worldView(world.campaignId).entities.length };
  const file = JSON.parse(JSON.stringify(exportWorldForge(world.campaignId)));
  const parsed = readWorldForge(file);
  assert.ok(!("error" in parsed), parsed.error);
  const shop = createWorkshop(world.owner.id, { title: "File back" }).id;
  assert.ok(!("error" in applyWorldImport(shop, { id: world.owner.id }, parsed)));
  assert.deepEqual([firstIn(shop, "The Reed Clan"), firstIn(shop, "Ash Company")], ["The River Crown", "The Ford League"], "through a file");
  assert.equal(getWorldDoc(shop).links.filter((entry) => entry.first).length, 1, "the mark arrived on one link, and on no other");
  assert.equal(getWorldDoc(shop).links.find((entry) => entry.label === "member of")?.rank, "Hired");
  const copy = cloneCampaign(world.owner.id, world.campaignId);
  assert.ok(copy && !("error" in copy), JSON.stringify(copy).slice(0, 200));
  const copyId = copy.id ?? copy.campaign?.id ?? copy.campaignId;
  assert.deepEqual([firstIn(copyId, "The Reed Clan"), firstIn(copyId, "Ash Company")], ["The River Crown", "The Ford League"], "through a campaign's copy");
  // The copy is its own: a tie cut there is still here.
  saveWorldDoc(copyId, { ...getWorldDoc(copyId), links: [] });
  assert.equal(firstIn(world.campaignId, "The Reed Clan"), "The River Crown");
  assert.deepEqual({ entries: Object.keys(getWorldDoc(world.campaignId).entries).length, members: worldView(world.campaignId).entities.length }, before, "the world lost or gained an entry");
});

await finish();
