// A look changes nothing (Jan's hole case, 2026-12-20). "I look at the hole"
// must only be described: no rope given, no gold booked, no item handled and
// no token moved for the character whose player only looked or asked. The
// refusal comes at call time, so the tool list (and the model's prompt cache)
// never changes.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, fakeModel } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-look-only");
const { onlyLooks, onlyLooksOver } = await import("../src/lib/dm/player-word-logic.ts");

const lines = (...texts) => texts.map((content) => ({ content, card: null }));

await test("What only looks: a look at a thing, never one that goes on to do something.", () => {
  for (const line of ["I look at the hole.", "I carefully examine the door.", "We peer into the hole.", "What is in the hole?"]) {
    assert.equal(onlyLooks(lines(line), true), true, line);
  }
  for (const line of ["I look for a rope in the pile.", "I look through the drawers.", "I look to buy a rope.", "I look at the hole and tie the rope.", "I look, then climb down.", "I search the hole.", "Can I look inside?", "I take the rope."]) {
    assert.equal(onlyLooks(lines(line), true), false, line);
  }
  assert.equal(onlyLooks([{ content: "I look at the hole.", card: "attack" }], true), false);
  assert.equal(onlyLooks(lines("Ich schaue mir das Loch an."), false, true), true);
  assert.equal(onlyLooks(lines("Ich schaue mir das Loch an."), false, false), false);
});

async function table(language = "english") {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: language } });
  const ai = await aiEngine(world);
  const brom = world.addHero({ name: "Brom", class: "fighter", level: 3, maxHp: 30, equipment: [{ name: "Rope, hempen (50 feet)", qty: 1 }] });
  const asks = async (line, name, args) => {
    world.say("dm", "A dark hole gapes in the cellar floor.");
    if (line) {
      world.say("player", line, brom);
    }
    ai.fresh();
    const out = await ai.invoke(name, args);
    return out;
  };
  const refusal = (out) => (out.ok === false ? String(out.error) : typeof out.result?.error === "string" ? out.result.error : null);
  return { world, ai, brom, asks, refusal };
}

await test("After a look, nothing is given, taken, handled or paid for the character.", async () => {
  const { world, brom, asks, refusal } = await table();
  const calls = [
    ["remove_item", { characterId: brom.id, item: "Rope, hempen (50 feet)" }],
    ["handle_item", { characterId: brom.id, item: "Rope, hempen (50 feet)", action: "drop" }],
    ["modify_gold", { characterId: brom.id, coins: "+5 gp", reason: "found" }],
  ];
  for (const [name, args] of calls) {
    const out = await asks("I look at the hole.", name, args);
    assert.match(refusal(out) ?? "", /only looked or asked/, `${name}: ${JSON.stringify(out)}`);
  }
  assert.equal(world.sheet(brom.id).equipment.find((item) => item.name.startsWith("Rope"))?.qty, 1, "the rope was touched for a look");
  world.close();
});

await test("A question may be answered with coin or loot, and a count of one's own purse may not.", async () => {
  for (const line of ["What is the reward?", "Will you pay us now?", "What do we find on them?", "How much gold do we get?", "I look under the bench.", "I look down.", "I look around."]) {
    assert.equal(onlyLooksOver(lines(line), true), false, line);
  }
  for (const line of ["How much gold do I have?", "How much coin have we got left?", "What's in my pack?", "I count my gold.", "I look at the hole."]) {
    assert.equal(onlyLooksOver(lines(line), true), true, line);
  }
  assert.equal(onlyLooksOver(lines("Was bekommen wir dafür?"), false, true), false);
  assert.equal(onlyLooksOver(lines("Ich zähle mein Gold."), false, true), true);
  const { world, brom, asks, refusal } = await table();
  const purse = world.sheet(brom.id).gold;
  const paid = await asks("What is the reward?", "modify_gold", { characterId: brom.id, coins: "+50 gp", reason: "the mayor pays the bounty" });
  assert.equal(refusal(paid), null, JSON.stringify(paid));
  assert.equal(world.sheet(brom.id).gold, purse + 50);
  const loot = await asks("What do we find on them?", "roll_treasure", { cr: 1, characterIds: [brom.id], reason: "the bandits" });
  assert.equal(refusal(loot), null, JSON.stringify(loot));
  world.close();
});

await test("A look costs nothing by itself, and a theft sent again with who took it stands.", async () => {
  const { world, ai, brom, asks, refusal } = await table();
  await world.invoke("modify_gold", { characterId: brom.id, coins: "+20 gp", reason: "purse" });
  const purse = world.sheet(brom.id).gold;
  const first = await asks("I look at the market.", "modify_gold", { characterId: brom.id, coins: "-5 gp", reason: "lost" });
  assert.match(refusal(first) ?? "", /a theft, a seizure/, JSON.stringify(first));
  assert.equal(world.sheet(brom.id).gold, purse);
  const again = await ai.invoke("modify_gold", { characterId: brom.id, coins: "-5 gp", reason: "a cutpurse took it" });
  assert.equal(refusal(again), null, JSON.stringify(again));
  assert.equal(world.sheet(brom.id).gold, purse - 5);
  // What a hero does with their own hands is never the world's.
  const drop = { characterId: brom.id, item: "Rope, hempen (50 feet)", action: "drop" };
  assert.match(refusal(await ai.invoke("handle_item", drop)) ?? "", /only looked or asked/);
  assert.match(refusal(await ai.invoke("handle_item", drop)) ?? "", /only looked or asked/);
  world.close();
});

await test("Coin the story says was found is not credited by the server after a count.", async () => {
  const { settleItemClaims } = await import("../src/lib/dm/item-claims.ts");
  for (const [line, credited] of [["I count my gold.", 0], ["I search the chest.", 1]]) {
    const { world, ai, brom } = await table();
    world.say("dm", "The chest stands open.");
    world.say("player", line, brom);
    const turn = ai.fresh();
    const told = "Brom finds 15 gold pieces.";
    const claims = [{ character: brom.id, name: "Brom", change: "gains", item: "15 gp", copper: 1500, quote: told, confirmed: true }];
    const calls = [];
    await settleItemClaims(world.campaign(), { turn, sheets: [world.sheet(brom.id)], claims, look: async (owed) => owed.map((claim) => ({ ...claim, confirmed: true })), run: async (call) => (calls.push(call), { ok: true }), unasked: true, told });
    assert.equal(calls.length, credited, line);
    world.close();
  }
});

await test("The world may still hand a hero a thing after a look.", async () => {
  const { world, brom, asks, refusal } = await table();
  const given = await asks("I look at the hole.", "grant_item", { characterId: brom.id, item: "Dagger" });
  assert.equal(refusal(given), null, JSON.stringify(given));
  world.close();
});

await test("A deed, a request to do it, another word or the console change things as before.", async () => {
  const { world, brom, asks, refusal } = await table();
  const deed = await asks("I look at the hole and drop the rope into it.", "handle_item", { characterId: brom.id, item: "Rope, hempen (50 feet)", action: "drop" });
  assert.equal(refusal(deed), null, JSON.stringify(deed));
  const leave = await asks("Can I look inside?", "modify_gold", { characterId: brom.id, coins: "+1 gp", reason: "found" });
  assert.equal(refusal(leave), null, JSON.stringify(leave));
  world.say("dm", "A coffer stands there.");
  world.say("player", "I look at the hole.", brom);
  const byHand = await world.invoke("modify_gold", { characterId: brom.id, coins: "+2 gp", reason: "found" });
  assert.equal(byHand.ok, true, JSON.stringify(byHand));
  world.close();
});

await test("At a German table the utility model's reading decides: looks true refuses, anything else changes as before.", async () => {
  const model = await fakeModel();
  const { world, ai, brom, refusal } = await table("german");
  model.pointAt(world);
  const rope = { characterId: brom.id, item: "Rope, hempen (50 feet)", action: "drop" };
  world.say("dm", "Ein dunkles Loch klafft im Kellerboden.");
  world.say("player", "Ich schaue mir das Loch an.", brom);
  ai.fresh();
  model.words([{ acts: false, holds: false, looks: true }]);
  const looked = await ai.invoke("handle_item", rope);
  assert.match(refusal(looked) ?? "", /only looked or asked/, JSON.stringify(looked));
  world.say("dm", "Ein dunkles Loch klafft im Kellerboden.");
  world.say("player", "Ich schaue mir das Loch an und lasse das Seil hinunter.", brom);
  ai.fresh();
  model.words([{ acts: true, holds: false, looks: false }]);
  const deed = await ai.invoke("handle_item", rope);
  assert.equal(refusal(deed), null, JSON.stringify(deed));
  world.close();
  model.close();
});

await test("Counting or checking what one already holds is a look: English lines read as looks, a deed in the same line does not.", () => {
  for (const line of ["I count my gold.", "We check our purse.", "I check my pack.", "I count the coins in my pouch."]) {
    assert.equal(onlyLooks(lines(line), true), true, line);
  }
  for (const line of ["I count my gold and buy the rope.", "I check my pack, then leave.", "I check the door.", "I take the gold."]) {
    assert.equal(onlyLooks(lines(line), true), false, line);
  }
});

await test("A count line pays nothing: roll_treasure is refused after it, at an English table and at a German one on the reader's looks.", async () => {
  const model = await fakeModel();
  const { world, ai, brom, refusal } = await table();
  model.pointAt(world);
  const hoard = { cr: 4, characterIds: [brom.id], reason: "the ogre's chest" };
  world.say("dm", "Der Ogerkadaver liegt im Gang.");
  world.say("player", "I count my gold.", brom);
  ai.fresh();
  const counted = await ai.invoke("roll_treasure", hoard);
  assert.match(refusal(counted) ?? "", /only looked at something or counted/, JSON.stringify(counted));
  // A deed is not held.
  world.say("dm", "Der Ogerkadaver liegt im Gang.");
  world.say("player", "I search the ogre's chest.", brom);
  ai.fresh();
  const searched = await ai.invoke("roll_treasure", hoard);
  assert.equal(refusal(searched), null, JSON.stringify(searched));
  world.close();
  const german = await table("german");
  model.pointAt(german.world);
  german.world.say("dm", "Der Ogerkadaver liegt im Gang.");
  german.world.say("player", "Ich zähle mein Gold.", german.brom);
  german.ai.fresh();
  model.words([{ acts: false, holds: false, looks: true }]);
  const zaehlt = await german.ai.invoke("roll_treasure", { cr: 4, characterIds: [german.brom.id], reason: "Beute" });
  assert.match(german.refusal(zaehlt) ?? "", /only looked at something or counted/, JSON.stringify(zaehlt));
  german.world.close();
  model.close();
});

await finish();
