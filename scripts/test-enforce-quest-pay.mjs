// What a quest pays, as the arc run of 2026-12-28 broke it (#55): 150 gold
// "as promised", 200 more a turn later, both into one hero's purse and
// nothing for the other three, because nothing on record said what had been
// promised.
import assert from "node:assert/strict";
import { call as http } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-quest-pay");
const { readReward, rewardDue, evenShares, rewardText, withPaid, PAID_BEFORE } = await import("../src/lib/dm/quest-reward-logic.ts");
const { paysFor } = await import("../src/lib/dm/quest-pay-reason-logic.ts");
const { copyQuests, insertQuest, listQuests } = await import("../src/lib/db/quests.ts");
const { renderQuestsForPrompt } = await import("../src/lib/dm/quest-logic.ts");
const { parseQuestCheck, questSteps, renderQuestSteps } = await import("../src/lib/dm/quest-check-logic.ts");
const { listMessagesPage } = await import("../src/lib/db/messages.ts");
const { listOpenItemProposals } = await import("../src/lib/db/item-proposals.ts");
const { listRecentAudit } = await import("../src/lib/db/sheet-audit.ts");
const { payQuestReward, settleQuestPay } = await import("../src/lib/dm/quest-reward.ts");
const model = await fakeModel();

const VOSS = "Lamp-Warden Aldric Voss";
const STEPS = ["Accept the escort contract from Lamp-Warden Aldric Voss in Veydra", "Meet Merchant-Kapetan Orlai Dusk and load the caravan", "Bring the caravan to the Second Lamp"];
const objectives = STEPS.map((text, at) => ({ id: `o${at + 1}`, text, done: false }));
const LONG = " The lamps gutter along the outer wall and the caravan bells go quiet one after another as the evening settles on Veydra.";

async function table(settings = {}, names = ["Sarnivax", "Ode", "Isk", "Wren"]) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, ...settings } });
  model.pointAt(world);
  const users = names.map((name, at) => (at ? world.addUser(name.toLowerCase()) : undefined));
  const heroes = names.map((name, at) => world.addHero({ ...(users[at] ? { user: users[at] } : {}), name, class: "fighter", level: 3, maxHp: 30, gold: 10 }));
  const purses = () => heroes.map((hero) => world.sheet(hero.id).gold + world.sheet(hero.id).copper / 100);
  const quest = () => listQuests(world.campaignId).at(-1);
  const notes = () => listMessagesPage(world.campaignId, 0, 50).filter((message) => message.authorType === "system").map((message) => message.content);
  return { world, users, heroes, purses, quest, notes };
}

await test("a promise is read as it is written, owed once, and shared evenly", () => {
  assert.deepEqual(readReward("100 gp each from Lamp-Warden Voss"), { copper: 10000, each: true, from: "Lamp-Warden Voss" });
  assert.deepEqual(readReward("200 gp from Voss, on return"), { copper: 20000, each: false, from: "Voss" });
  assert.deepEqual(readReward("50 gp now and 50 gp at the tower, each"), { copper: 10000, each: true, from: "" });
  assert.deepEqual(readReward("1,500 gold"), { copper: 150000, each: false, from: "" });
  assert.equal(readReward("The thanks of the city"), null);
  assert.equal(rewardText(readReward("5 sp each")), "5 sp each");
  const all = { copper: 20001, each: false, from: "", paid: {} };
  assert.deepEqual([...rewardDue(all, ["a", "b", "c", "d"])], [["a", 5001], ["b", 5000], ["c", 5000], ["d", 5000]]);
  // One paid the whole of it ahead: nobody is owed more than was promised.
  assert.equal(rewardDue(withPaid(all, new Map([["a", 20001]])), ["a", "b", "c", "d"]).size, 0);
  assert.deepEqual([...rewardDue({ copper: 100, each: true, from: "", paid: { a: 50 } }, ["a", "b"])], [["a", 50], ["b", 100]]);
  assert.deepEqual([...rewardDue({ copper: 100, each: true, from: "", paid: { [PAID_BEFORE]: 100 } }, ["x", "y"])], []);
  assert.deepEqual([...evenShares(new Map([["a", 15000]]), ["a", "b", "c", "d"])], [["a", -11250], ["b", 3750], ["c", 3750], ["d", 3750]]);
});

await test("a coin's reason names the quest it pays for, and loot, a sale or a wager names none", () => {
  const quest = { title: "The Veydra Contract", objectives, reward: { copper: 1, each: true, from: VOSS, paid: {} } };
  const pays = (reason) => paysFor(reason, quest, "english") > 0;
  // The run's own reasons.
  assert.equal(pays("The Veydra contract's promised pay, counted twice by Lamp-Warden Voss"), true);
  assert.equal(pays("The Dusk-Road contract's pay, handed over at the lamp-warden's table"), true);
  assert.equal(pays("Signing the Dusk-Road escort contract pays a hundred gold on signing."), true);
  for (const reason of ["Sold a disguise kit and a little bag of sand to a trader in the outer market", "Three amphorae of the Compact's coin under the Third Lamp", "Gained in the story", "Found in the drowned chest", "Won at dice from the caravan guards", ""]) {
    assert.equal(pays(reason), false, reason);
  }
});

await test("a promise stands on the quest from set_quest, the GM's next prompt holds it, and words that name no coin are sent back", async () => {
  const { world, heroes, quest } = await table();
  const engine = await aiEngine(world);
  const out = await engine.invoke("set_quest", { title: "The Veydra Contract", objectives: STEPS, reward: `100 gp each from ${VOSS}` });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual([quest().reward.copper, quest().reward.each, quest().reward.from], [10000, true, VOSS]);
  assert.match(renderQuestsForPrompt(listQuests(world.campaignId), 1200, heroes.map((hero) => hero.id)), /The Veydra Contract .*\{pays 100 gp each from Lamp-Warden Aldric Voss\}/);
  const bad = await engine.invoke("set_quest", { quest: "The Veydra Contract", reward: "the thanks of the city" });
  assert.match(bad.error, /names no coin/);
  // Restated without a word on pay, it keeps it.
  await engine.invoke("set_quest", { quest: "The Veydra Contract", status: "active" });
  assert.equal(quest().reward.copper, 10000);
});

await test("pay handed to one hero for the party's job is every hero's, and the same job is not paid again (the run's 150, then 200)", async () => {
  const { world, heroes, purses, quest, notes } = await table();
  insertQuest({ campaignId: world.campaignId, title: "The Veydra Contract", objectives });
  model.script([
    reply({ calls: [call("modify_gold", { characterId: heroes[0].id, delta: 150, reason: "The Veydra contract's promised pay, counted twice by Lamp-Warden Voss" })] }),
    reply({ text: `Voss counts the coin out on the table, twice.${LONG}` }),
  ]);
  await model.turn(world, "I ask the warden for our pay.", heroes[0].id, heroes[0].userId);
  assert.deepEqual(purses(), [47.5, 47.5, 47.5, 47.5]);
  assert.ok(notes().some((note) => /The pay for The Veydra Contract is the party's: Ode 37 gp 5 sp/.test(note)), notes().join(" | "));
  model.script([
    reply({ calls: [call("modify_gold", { characterId: heroes[0].id, delta: 200, reason: "The Dusk-Road contract's pay, handed over at the lamp-warden's table" })] }),
    reply({ text: `The purse is already heavy at his belt as he steps out into the street.${LONG}` }),
  ]);
  await model.turn(world, "I leave the warden's table with our pay.", heroes[0].id, heroes[0].userId);
  assert.deepEqual(purses(), [47.5, 47.5, 47.5, 47.5], "nothing is paid a second time");
  const answers = model.requests.flatMap((request) => request.messages).filter((entry) => entry.role === "tool").map((entry) => String(entry.content));
  assert.ok(answers.some((text) => /was already paid today: 150 gp in all/.test(text)), answers.join(" | ").slice(0, 400));
  assert.equal(Object.keys(quest().reward.paid).length, 4);
});

await test("each hero paid by their own call keeps what they were paid, and what was promised to each reaches every one of them", async () => {
  const { world, heroes, purses, quest } = await table();
  insertQuest({ campaignId: world.campaignId, title: "The Veydra Contract", objectives, reward: { copper: 20000, each: true, from: VOSS, paid: {} } });
  const reason = "Signing the Veydra contract pays a hundred gold on signing.";
  model.script([reply({ calls: heroes.map((hero) => call("modify_gold", { characterId: hero.id, delta: 100, reason })) }), reply({ text: `Four purses, one after another.${LONG}` })]);
  await model.turn(world, "We sign.", heroes[0].id, heroes[0].userId);
  assert.deepEqual(purses(), [110, 110, 110, 110]);
  assert.deepEqual(Object.values(quest().reward.paid), [10000, 10000, 10000, 10000]);
  // The second half, put in one purse: the others get theirs from the same table.
  model.script([reply({ calls: [call("modify_gold", { characterId: heroes[1].id, delta: 100, reason: "The second half of the Veydra contract" })] }), reply({ text: `He slides the purse across.${LONG}` })]);
  await model.turn(world, "We come for the rest.", heroes[1].id, heroes[1].userId);
  assert.deepEqual(purses(), [210, 210, 210, 210]);
  // All of it is paid: more is refused, unless it is truly another sum.
  const engine = await aiEngine(world);
  const again = await engine.invoke("modify_gold", { characterId: heroes[0].id, delta: 200, reason: "The Veydra contract's pay" });
  assert.match(again.error, /promised 200 gp each from Lamp-Warden Aldric Voss, and all of it is paid/);
  const more = await engine.invoke("modify_gold", { characterId: heroes[0].id, delta: 5, reason: "The Veydra contract's pay, and a tip from the clerk", additional: true });
  assert.equal(more.ok, true, more.error);
});

await test("more than is owed is sent back with what is owed; the whole party's sum in one call is shared", async () => {
  const { world, heroes, purses } = await table();
  insertQuest({ campaignId: world.campaignId, title: "The Veydra Contract", objectives, reward: { copper: 20000, each: false, from: VOSS, paid: {} } });
  const engine = await aiEngine(world);
  const over = await engine.invoke("party_award", { characterIds: heroes.map((hero) => hero.id), gold: 800, reason: "The Veydra contract is paid" });
  assert.match(over.error, /promised 200 gp to share from Lamp-Warden Aldric Voss: 200 gp is still owed, 50 gp to each of Sarnivax, Ode, Isk, Wren/);
  assert.deepEqual(purses(), [10, 10, 10, 10]);
  const paid = await engine.invoke("party_award", { characterIds: heroes.map((hero) => hero.id), gold: 200, reason: "The Veydra contract is paid" });
  assert.equal(paid.ok, true, paid.error);
  assert.deepEqual(purses(), [60, 60, 60, 60]);
});

await test("a finished quest pays by itself: at once when nobody owes it, and when the party meets the one who does", async () => {
  const { world, purses, quest, notes } = await table();
  insertQuest({ campaignId: world.campaignId, title: "The Veydra Contract", objectives, reward: { copper: 10000, each: true, from: VOSS, paid: {} } });
  const engine = await aiEngine(world);
  const done = await engine.invoke("set_quest", { quest: "The Veydra Contract", status: "done" });
  assert.match(done.result?.note ?? done.note, /the server pays every hero what is still owed when Lamp-Warden Aldric Voss is there, so do not pay it by hand/);
  assert.match(renderQuestsForPrompt(listQuests(world.campaignId), 1200, []), /\{pays 100 gp each from Lamp-Warden Aldric Voss; done, and the server pays the rest/);
  settleQuestPay(world.campaign(), { id: "t1" }, ["Brother Reed"]);
  assert.deepEqual(purses(), [10, 10, 10, 10], "Voss is a day away");
  settleQuestPay(world.campaign(), { id: "t2" }, ["Warden Voss"]);
  assert.deepEqual(purses(), [110, 110, 110, 110]);
  assert.ok(notes().some((note) => /Lamp-Warden Aldric Voss pays for The Veydra Contract: Sarnivax 100 gp, Ode 100 gp/.test(note)), notes().join(" | "));
  settleQuestPay(world.campaign(), { id: "t3" }, ["Warden Voss"]);
  assert.deepEqual(purses(), [110, 110, 110, 110], "once");
  assert.equal(renderQuestsForPrompt([quest()], 1200, world.campaign() && Object.keys(quest().reward.paid)), "", "a paid quest leaves the prompt");
  insertQuest({ campaignId: world.campaignId, title: "Bounty on the marsh wolves", status: "done", objectives: [], reward: { copper: 4000, each: false, from: "", paid: {} } });
  settleQuestPay(world.campaign(), { id: "t4" }, []);
  assert.deepEqual(purses(), [120, 120, 120, 120]);
});

await test("a paid quest stays paid when a hero dies or a new one sits down", async () => {
  const { world, heroes, purses, quest } = await table();
  insertQuest({ campaignId: world.campaignId, title: "Marsh wolves", status: "done", objectives: [], reward: { copper: 40000, each: false, from: "", paid: {} } });
  insertQuest({ campaignId: world.campaignId, title: "The Veydra Contract", status: "done", objectives, reward: { copper: 10000, each: true, from: "", paid: {} } });
  settleQuestPay(world.campaign(), { id: "t1" }, []);
  assert.deepEqual(purses(), [210, 210, 210, 210]);
  assert.equal(quest().reward.settled, true);
  world.patch(heroes[3].id, { deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  const late = world.addHero({ name: "Late", class: "fighter", level: 3, maxHp: 30, gold: 10 });
  settleQuestPay(world.campaign(), { id: "t2" }, []);
  assert.deepEqual(purses(), [210, 210, 210, 210], "the survivors were paid the dead hero's share again");
  assert.equal(world.sheet(late.id).gold, 10, "a newcomer was paid for a job done before them");
  // Paid by hand while it was open, it closes when it is done.
  insertQuest({ campaignId: world.campaignId, title: "The Lamp", status: "done", objectives: [], reward: { copper: 100, each: true, from: VOSS, paid: Object.fromEntries([...heroes, late].map((hero) => [hero.id, 100])) } });
  settleQuestPay(world.campaign(), { id: "t3" }, []);
  assert.equal(quest().reward.settled, true);
  // A share already with a hero who died is not owed to the others.
  const half = { copper: 300, each: false, from: "", paid: { a: 50, b: 50, gone: 50 } };
  assert.deepEqual([...rewardDue(half, ["a", "b"])], [["a", 75], ["b", 75]]);
});

await test("where the table approves what reaches it, a quest's pay is an offer to each player", async () => {
  const { world, purses } = await table({ inventoryApprovals: true });
  insertQuest({ campaignId: world.campaignId, title: "Marsh wolves", status: "done", objectives: [], reward: { copper: 4000, each: true, from: "", paid: {} } });
  settleQuestPay(world.campaign(), { id: "t1" }, []);
  settleQuestPay(world.campaign(), { id: "t2" }, []);
  assert.deepEqual(purses(), [10, 10, 10, 10]);
  assert.equal(listOpenItemProposals(world.campaignId).length, 4, "offered once each");
});

await test("pay the hero has already spent is not handed to the others out of nothing", async () => {
  const { world, heroes, purses } = await table();
  insertQuest({ campaignId: world.campaignId, title: "The Veydra Contract", objectives });
  const engine = await aiEngine(world);
  const paid = await engine.invoke("modify_gold", { characterId: heroes[0].id, delta: 150, reason: "The Veydra contract's promised pay" });
  assert.equal(paid.ok, true, paid.error);
  // Spent at a stall while the turn was still being told.
  world.patch(heroes[0].id, { gold: 30, copper: 0 });
  settleQuestPay(world.campaign(), engine.turn(), []);
  assert.deepEqual(purses(), [7.5, 17.5, 17.5, 17.5], "what is left of the pay is shared, and no more");
});

await test("pay the GM offers each player is the quest's pay, and is not offered a second time", async () => {
  const { world, heroes, quest } = await table({ inventoryApprovals: true });
  insertQuest({ campaignId: world.campaignId, title: "The Veydra Contract", status: "done", objectives, reward: { copper: 10000, each: true, from: "", paid: {} } });
  model.script([reply({ calls: heroes.map((hero) => call("modify_gold", { characterId: hero.id, delta: 100, reason: "The Veydra contract is paid" })) }), reply({ text: `Four purses, one after another.${LONG}` })]);
  await model.turn(world, "We come for our pay.", heroes[0].id, heroes[0].userId);
  assert.equal(listOpenItemProposals(world.campaignId).length, 4, "one offer for each hero");
  assert.deepEqual(Object.values(quest().reward.paid), [10000, 10000, 10000, 10000]);
  // The whole party's pay offered to one of them is offered to each instead.
  const shared = await table({ inventoryApprovals: true });
  insertQuest({ campaignId: shared.world.campaignId, title: "Marsh wolves", status: "done", objectives: [], reward: { copper: 20000, each: false, from: "", paid: {} } });
  const engine = await aiEngine(shared.world);
  await engine.invoke("modify_gold", { characterId: shared.heroes[0].id, delta: 200, reason: "The pay for the marsh wolves" });
  settleQuestPay(shared.world.campaign(), engine.turn(), []);
  assert.deepEqual(listOpenItemProposals(shared.world.campaignId).map((offer) => [offer.characterId, JSON.parse(offer.argsJson).coins]), shared.heroes.map((hero) => [hero.id, "+50 gp"]));
  assert.deepEqual(Object.values(shared.quest().reward.paid), [5000, 5000, 5000, 5000]);
});

await test("a quest on the GM's side of the log pays nobody by itself, and its name reaches no player", async () => {
  const { world, heroes, purses, quest, notes } = await table();
  insertQuest({ campaignId: world.campaignId, title: "Unmask the Duke", status: "done", objectives: [], visibility: "dm", reward: { copper: 10000, each: true, from: "", paid: {} } });
  settleQuestPay(world.campaign(), { id: "t1" }, []);
  assert.deepEqual(purses(), [10, 10, 10, 10]);
  // Paid out by the GM's own hand, the coin comes and the name does not.
  payQuestReward(world.campaign(), quest().id);
  assert.deepEqual(purses(), [110, 110, 110, 110]);
  const history = listRecentAudit(world.campaignId, 20).map((entry) => entry.reason);
  assert.equal([...notes(), ...history].filter((line) => /Duke/.test(line)).length, 0, [...notes(), ...history].join(" | "));
  assert.equal(world.sheet(heroes[0].id).gold, 110);
});

await test("a person writes a quest's pay in the log and pays it out from there, and a copied campaign pays nothing twice", async () => {
  const { world, users, purses, quest } = await table();
  const quests = await world.route("campaigns/[campaignId]/quests");
  const one = await world.route("campaigns/[campaignId]/quests/[questId]");
  const params = { campaignId: world.campaignId };
  world.signIn(world.owner ?? users[0]);
  const bad = await http(quests, "POST", { title: "The Lamp", reward: "a favour" }, params);
  assert.equal(bad.status, 400);
  const made = await http(quests, "POST", { title: "The Lamp", objectives: ["Light it"], reward: "80 gp from Reed" }, params);
  assert.deepEqual([made.json.quest.reward.copper, made.json.quest.owed], [8000, 8000]);
  const paid = await http(one, "PATCH", { status: "done", pay: true }, { ...params, questId: quest().id });
  assert.equal(paid.json.quest.owed, 0);
  assert.deepEqual(purses(), [30, 30, 30, 30]);
  await http(one, "PATCH", { pay: true }, { ...params, questId: quest().id });
  assert.deepEqual(purses(), [30, 30, 30, 30]);
  world.signIn(users[1]);
  const theirs = await http(one, "PATCH", { pay: true }, { ...params, questId: quest().id });
  assert.equal(theirs.status, 403, "a player pays nobody");
  const read = await http(quests, "GET", undefined, params);
  assert.equal(read.json.quests.at(-1).reward.from, "Reed");
  const other = await openWorld({ gameSettings: {} });
  copyQuests(world.campaignId, other.campaignId);
  assert.deepEqual(listQuests(other.campaignId).at(-1).reward.paid, { [PAID_BEFORE]: 2000 });
});

await test("the chapter's quest check reads a promise nobody wrote down, for a new job and for one on the log", () => {
  const quest = { id: "q", title: "The Veydra Contract", status: "active", objectives, reward: null };
  assert.match(renderQuestSteps(questSteps([{ ...quest, reward: { copper: 10000, each: true, from: "Voss", paid: {} } }])), /^Quest: The Veydra Contract \(pays 100 gp each from Voss\)\n1\. /);
  const read = parseQuestCheck('{"done": [1], "taken": {"title": "Wolves", "goal": "Hunt them", "pay": "40 gp from Mira"}, "promised": [{"step": 2, "pay": "100 gp each from Voss"}, {"step": 9, "pay": "1 gp"}]}', 3);
  assert.deepEqual(read, { done: [{ at: 0, quote: "" }], taken: { title: "Wolves", goal: "Hunt them", pay: "40 gp from Mira" }, promised: [{ step: 1, pay: "100 gp each from Voss" }] });
  assert.deepEqual(parseQuestCheck('{"done": [], "taken": null}', 3), { done: [], taken: null, promised: [] });
});

await test("the console offers the promised pay only where the host keeps it", async () => {
  const { fieldForHost } = await import("../src/lib/dm/catalog-types.ts");
  const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");
  const binder = await import("../src/lib/dm/catalog-binder.ts");
  const field = Object.values(binder).flat().flatMap((entry) => entry?.fields ?? []).find((entry) => entry.name === "reward");
  assert.equal(fieldForHost(field, () => false), null, "an older host dropped what was typed here without a word");
  assert.equal(fieldForHost(field, (feature) => SERVER_FEATURES[feature] === true)?.name, "reward");
});

model.close();
await finish();
