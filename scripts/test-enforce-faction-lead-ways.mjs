// A faction's or a culture's own leader and nerve answers (issue 1500, step
// 4's "faction and culture pickers"; src/lib/worldforge/company.ts
// companyLeadWaysSlot). The same three answers a creature and a prepared
// fight give, as that people's default. A fight that names the faction or
// culture as its own reads them after its own answers and its leader's
// block, one answer at a time (src/lib/dm/lead-ways.ts). The engine's alone:
// "the model never sees them", and neither does a player.
import assert from "node:assert/strict";
import { clearDice, dice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-faction-lead-ways");

// The suites' worlds field enemies of steady nerve; this one is about the save.
process.env.ENEMY_MORALE = "rolled";

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const encounters = await import("../src/lib/db/encounters.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { preparedFightsBlock } = await import("../src/lib/dm/prepared-encounter-tool.ts");
const { createWorldEntity, getWorldDoc, saveWorldDoc, updateWorldEntity, worldView } = await import("../src/lib/db/world-forge.ts");
const { fightSource } = await import("../src/lib/dm/company-fill.ts");
const { sideLeadWays } = await import("../src/lib/dm/lead-ways.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { listEventsSince } = await import("../src/lib/events.ts");
const { fightPrep, readFightSource } = await import("../src/lib/dm/fight-prep-logic.ts");

const hero = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});
const friend = world.addHero({
  name: "Orin", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Mace", qty: 1, equipped: true }],
});

const made = (input) => {
  const out = createWorldEntity(world.campaignId, input);
  assert.ok(out.entity, out.error);
  return out.entity;
};
const entry = (ref) => worldView(world.campaignId).entities.find((entity) => entity.ref === ref).entry;
const WAYS = { shows: "plain", stands: "front", falls: "hold" };
const clan = made({ typeId: "t_faction", name: "The Reed Clan", tagline: "They hold the river crossings.", leadWays: WAYS });
const folk = made({ typeId: "t_culture", name: "River Folk", text: "They live by the water.", leadWays: { falls: "next" } });
const plain = made({ typeId: "t_faction", name: "The Silent Hand", tagline: "They say nothing." });

// A captain over the dummies: challenge 1 where theirs is 1/4, the same kind
// and size as they are, so by its looks nothing about it shows.
const captain = (leadWays) => ({ stats: { cr: 1, abilities: { ...DUMMY.abilities, cha: 14 }, ...(leadWays ? { leadWays } : {}) } });

async function stage(count, patches = {}) {
  await kit.endFight();
  await kit.fight(count, { heroFaces: { [hero.id]: 20, [friend.id]: 18 } });
  const fielded = world.enemies();
  fielded.forEach((enemy, index) => {
    if (patches[index]) {
      kit.setEnemy(enemy.id, { ...patches[index], stats: { ...DUMMY, ...(patches[index].stats ?? {}) } });
    }
    kit.place(enemy.id, 8 + index, 7);
  });
  kit.place(hero.id, 1, 1);
  kit.place(friend.id, 1, 3);
  clearDice();
  diceLog();
  return fielded.map((enemy) => kit.enemy(enemy.id));
}
const rows = () => encounters.listEnemies(world.encounter().id);
// Whose fight it is, as a deployed prepared fight's row would hold it.
const fightIs = (ref) => encounters.setEncounterSource(world.encounter().id, fightSource(world.campaignId, ref));
const hurt = async (enemy, amount = 100) => {
  const out = await world.invoke("damage_enemy", { enemyId: enemy.id, amount, type: "bludgeoning", source: "hazard" });
  assert.equal(out.ok, true, out.error);
  return out.result;
};
const d20s = () => diceLog().filter((die) => die.sides === 20).length;
const seen = () => activePublicEncounter(world.campaignId);
const marked = (view) => view.enemies.filter((enemy) => enemy.leader).map((enemy) => enemy.id);
const SECRET = /leadWays|lead_ways|prepared_source|"shows"|"stands"|"falls"/;

await test("a faction and a culture keep their answers; a god keeps none, and words this list does not know are dropped", () => {
  assert.deepEqual(entry(clan.ref).leadWays, WAYS);
  assert.deepEqual(entry(folk.ref).leadWays, { falls: "next" });
  assert.ok(!("leadWays" in entry(plain.ref)), "a faction nobody spoke for gained answers");
  const god = made({ typeId: "t_deity", name: "The Drowned Mother", tagline: "A god.", leadWays: WAYS });
  assert.ok(!("leadWays" in entry(god.ref)));
  updateWorldEntity(world.campaignId, plain.ref, { leadWays: { shows: "loud", stands: "behind", falls: 3 } });
  assert.deepEqual(entry(plain.ref).leadWays, { stands: "behind" });
  updateWorldEntity(world.campaignId, plain.ref, { notes: "changed" });
  assert.deepEqual(entry(plain.ref).leadWays, { stands: "behind" }, "an edit of something else took them");
  updateWorldEntity(world.campaignId, plain.ref, { leadWays: {} });
  assert.ok(!("leadWays" in entry(plain.ref)), "as usual on all three stores nothing");
});

await test("a people that says only how it is led can be a fight's source, and gives the storyteller no line", () => {
  assert.deepEqual(fightSource(world.campaignId, clan.ref), { name: "The Reed Clan", tactics: "", leadWays: WAYS });
  assert.equal(fightSource(world.campaignId, plain.ref), null);
  assert.deepEqual(fightPrep("", [], readFightSource({ name: "The Reed Clan", leadWays: WAYS })), { from: "none", line: "" });
});

await test("a fight that names nobody is led as before", async () => {
  const [boss] = await stage(3, { 0: captain() });
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), {});
  assert.deepEqual(marked(seen()), []);
  dice(14, 15);
  await hurt(boss);
  assert.equal(d20s(), 2, "the leader's fall tests the two that are left");
});

await test("a fight that names the faction is led by the faction's answers where nothing nearer says", async () => {
  const [boss] = await stage(3, { 0: captain() });
  fightIs(clan.ref);
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), WAYS);
  assert.deepEqual(marked(seen()), [boss.id], "plain to see, as the clan's leaders are");
  await hurt(boss);
  assert.equal(d20s(), 0, "they fight on: nobody's nerve is tested");
  assert.ok(rows().filter((enemy) => enemy.id !== boss.id).every((enemy) => enemy.status === "alive" && !enemy.conditions.includes("frightened")));
});

await test("the leader's own block is nearer than the faction, and the fight's word nearer than both, answer by answer", async () => {
  await stage(3, { 0: captain({ shows: "found", falls: "next" }) });
  fightIs(clan.ref);
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), { shows: "found", stands: "front", falls: "next" }, "the faction fills only what the creature left unsaid");
  encounters.setEncounterLeadWays(world.encounter().id, { falls: "break", stands: "behind" });
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), { shows: "found", stands: "behind", falls: "break" });
  assert.deepEqual(marked(seen()), [], "the creature said the party has to find it");
});

await test("a culture is read the same way", async () => {
  const [boss] = await stage(3, { 0: captain() });
  fightIs(folk.ref);
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), { falls: "next" });
  await hurt(boss);
  assert.equal(d20s(), 0, "the next one takes over: nobody's nerve is tested");
});

let count = 0;
const prepare = (source) =>
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name: `Ford ${(count += 1)}`,
    enemies: [{ monster: "bandit-captain", count: 1 }, { monster: "bandit", count: 3 }],
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras: { source },
    createdByUserId: world.owner.id,
  });

await test("a deployed prepared fight carries its faction's answers, as they stood when it began", async () => {
  await kit.endFight();
  const outcome = await deployTemplate(world.campaign(), world.owner.id, prepare(clan.ref));
  assert.ok(!("error" in outcome), JSON.stringify(outcome).slice(0, 300));
  assert.deepEqual(encounters.getEncounterSource(world.encounter().id), { name: "The Reed Clan", tactics: "", leadWays: WAYS });
  assert.deepEqual(encounters.getEncounterLeadWays(world.encounter().id), {}, "the fight's own answers stay its own");
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), WAYS);
  const lead = rows().find((enemy) => /captain/.test(enemy.slug));
  assert.deepEqual(marked(seen()), [lead.id]);
  updateWorldEntity(world.campaignId, clan.ref, { leadWays: { shows: "found" } });
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), WAYS, "a page edited since does not change this fight");
  await kit.endFight();
  await deployTemplate(world.campaign(), world.owner.id, prepare(clan.ref));
  assert.deepEqual(sideLeadWays(world.encounter(), rows()), { shows: "found" }, "the next fight has the page as it is now");
  updateWorldEntity(world.campaignId, clan.ref, { leadWays: WAYS });
});

await test("the screens are told of a leader the faction makes plain to see, not only the next one to ask", async () => {
  await kit.endFight();
  await deployTemplate(world.campaign(), world.owner.id, prepare(clan.ref));
  const lead = rows().find((enemy) => /captain/.test(enemy.slug));
  const told = listEventsSince(world.campaignId, 0, 100_000).filter((event) => event.type === "encounter_updated").at(-1);
  const payload = typeof told.payload === "string" ? JSON.parse(told.payload) : told.payload;
  assert.deepEqual(marked(payload.encounter), [lead.id], "every open board drew a side with nobody leading it");
});

await test("nobody is told: not the storyteller's game state, not a player's view of the fight", async () => {
  await kit.endFight();
  await deployTemplate(world.campaign(), world.owner.id, prepare(clan.ref));
  assert.equal(preparedFightsBlock(world.campaign()), "", "a people that says only how it is led writes no line of prep");
  const view = JSON.stringify(seen());
  assert.ok(view.length > 100, "there is a view to read");
  assert.ok(!SECRET.test(view), "the fight's list carries the answers");
  await kit.endFight();
});

await test("answers given in the workshop reach a campaign that brought the faction in before anybody could give them", () => {
  const shop = createWorkshop(world.owner.id, { title: "Reeds" }).id;
  const source = createWorldEntity(shop, { typeId: "t_faction", name: "The Eel Kin", tagline: "They fish." }).entity;
  const target = createWorkshop(world.owner.id, { title: "Reeds in play" }).id;
  const bring = () => runContentImport({ sourceId: shop, campaignId: target, selection: ["factions", "world"], houseRulesMode: "replace" });
  bring();
  const there = () => worldView(target).entities.find((entity) => entity.name === "The Eel Kin");
  // As an import made before the answers existed left it: no reading of them.
  const doc = getWorldDoc(target);
  for (const origin of Object.values(doc.origins)) delete origin.at.leadWays;
  saveWorldDoc(target, doc);
  updateWorldEntity(shop, source.ref, { leadWays: WAYS });
  assert.deepEqual(bring().worldConflicts ?? [], []);
  assert.deepEqual(there().entry.leadWays, WAYS);
  updateWorldEntity(shop, source.ref, { leadWays: {} });
  bring();
  assert.ok(!("leadWays" in there().entry), "taken back there, taken back here");
});

await finish();
