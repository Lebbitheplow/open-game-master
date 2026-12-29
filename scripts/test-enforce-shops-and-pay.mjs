// Shops and trades as the arc run of 2026-12-28 broke them:
//   #10 a hero trades at the shops of the place they stand in, in the Market
//       and with the GM alike; one shop stays one shop under its name with or
//       without the article; one opened just before the walk there comes along;
//   #35 a purchase says when the buyer asked for more than was bought;
//   #53 a sale sent as goods and coin apart is held, with the server's price;
//   #54 a shop whose name says a trade stocks it, and sells what it makes.
import assert from "node:assert/strict";
import { call as http } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-shops-and-pay");
const { insertShop, listShops, getShop } = await import("../src/lib/db/shops.ts");
const { getCurrentLocation } = await import("../src/lib/db/locations.ts");
const { countAsked } = await import("../src/lib/dm/count-asked-logic.ts");
const { speaksOfSelling } = await import("../src/lib/dm/sale-pieces.ts");
const { tradeOf, madeHere } = await import("../src/lib/dm/shop-trade-logic.ts");
const { stockPool, tradeCall } = await import("../src/lib/dm/shop-tools.ts");
const { getHeroPlace } = await import("../src/lib/db/hero-place.ts");
const model = await fakeModel();
const ROPE = [{ itemName: "Rope", qty: 5, priceCp: 100, note: "" }];

async function table(names = ["Sarnivax", "Ode", "Isk", "Wren"]) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const users = names.map((name, at) => (at ? world.addUser(name.toLowerCase()) : undefined));
  const heroes = names.map((name, at) => world.addHero({ ...(users[at] ? { user: users[at] } : {}), name, class: "fighter", level: 5, maxHp: 40, gold: 300 }));
  const go = async (args) => {
    const out = await world.invoke("move_party", { visionClear: false, ...args });
    assert.equal(out.ok, true, out.error);
  };
  await go({ name: "Veydra", scene: "city", layoutDescription: "A city of glass towers." });
  return { world, users, heroes, go };
}

await test("the Market and the GM both read the shops where the hero stands", async () => {
  const { world, users, heroes, go } = await table();
  const [sarn, ode, isk, wren] = heroes;
  const home = insertShop(world.campaignId, { name: "The Lamp Row", locationId: getCurrentLocation(world.campaignId).id, locationName: "Veydra", stock: ROPE });
  await go({ name: "The Ninth Step", distance: "a day", characterIds: [ode.id, isk.id, wren.id] });
  const temple = insertShop(world.campaignId, { name: "The Step Market", locationId: getCurrentLocation(world.campaignId).id, locationName: "The Ninth Step", stock: ROPE });
  assert.equal(getHeroPlace(world.campaignId, sarn.id).name, "Veydra");
  assert.equal(getHeroPlace(world.campaignId, ode.id).name, "The Ninth Step");
  assert.equal(getHeroPlace(world.campaignId, null).name, "The Ninth Step");
  const shops = await world.route("campaigns/[campaignId]/shops");
  const trade = await world.route("campaigns/[campaignId]/shops/[shopId]/trade");
  const ask = async (user, mod, method, body, params = {}) => {
    world.signIn(user);
    return http(mod, method, body, { campaignId: world.campaignId, ...params });
  };
  const odes = await ask(users[1], shops, "GET");
  assert.deepEqual([odes.json.here.name, odes.json.shops.map((shop) => shop.name)], ["The Ninth Step", ["The Step Market"]]);
  assert.equal((await ask(users[1], trade, "POST", { action: "buy", item: "Rope" }, { shopId: temple.id })).status, 200);
  const far = await ask(users[1], trade, "POST", { action: "buy", item: "Rope" }, { shopId: home.id });
  assert.equal(far.status, 409);
  // The scene cuts to Sarnivax: Ode is still at the temple, and so is her market.
  await go({ name: "Veydra", characterIds: [sarn.id] });
  const still = await ask(users[1], shops, "GET");
  assert.deepEqual([still.json.here.name, still.json.shops.map((shop) => shop.name)], ["The Ninth Step", ["The Step Market"]]);
  const refused = await ask(users[1], trade, "POST", { action: "buy", item: "Rope" }, { shopId: home.id });
  assert.match(refused.json.error, /The Lamp Row is not at The Ninth Step, where Ode is now/);
  // A purchase the GM makes with no shop named finds the buyer's own market.
  assert.deepEqual([ode, sarn].map((hero) => tradeCall(world.campaign(), { characterId: hero.id, action: "buy", item: "Rope" }).args.shop), ["The Step Market", "The Lamp Row"]);
});

await test("a town's shop is one shop, with or without its article, and one opened on the way there comes along", async () => {
  const { world, heroes, go } = await table(["Ode"]);
  void heroes;
  await go({ name: "Veydra outer market", partOf: "Veydra", scene: "market" });
  const first = insertShop(world.campaignId, { name: "The Salt-Market Apothecary", kind: "apothecary", locationId: getCurrentLocation(world.campaignId).id, locationName: "Veydra outer market", stock: ROPE });
  await go({ name: "The Ninth Step", partOf: "Veydra", scene: "temple" });
  const again = await world.invoke("open_shop", { name: "Salt-Market Apothecary", kind: "apothecary", size: "town" });
  assert.equal(again.ok, true, again.error);
  assert.equal(again.result.reopened, true);
  assert.equal(listShops(world.campaignId).filter((shop) => /Apothecary/.test(shop.name)).length, 1);
  assert.equal(getShop(first.id).locationName, "The Ninth Step", "it is where the story says it is");
  // Another town's store of the same name is another store.
  await go({ name: "Low Ferry", scene: "town", distance: "a day" });
  const other = await world.invoke("open_shop", { name: "Salt-Market Apothecary", kind: "apothecary", size: "town" });
  assert.equal(other.result.reopened, false);
  // Opened first and walked to second, in one turn of the storyteller's.
  model.script([
    reply({ calls: [call("open_shop", { name: "The Tar Loft", kind: "outfitter", size: "town" })] }),
    reply({ calls: [call("move_party", { name: "The Quay", partOf: "Low Ferry", scene: "harbour", visionClear: false })] }),
    reply({ text: "The Tar Loft's shutters are up, and the quay smells of rope." }),
  ]);
  await model.turn(world, "We walk to the quay and look for a chandlery.", heroes[0].id, heroes[0].userId);
  assert.equal(listShops(world.campaignId).find((shop) => shop.name === "The Tar Loft").locationName, "The Quay");
});

await test("how many a buyer asks for is read beside the thing itself", () => {
  const four = "I buy a Potion of Healing for each of us, four in all, and pay from my purse.";
  assert.equal(countAsked(four, "Potion of Healing", 4, "english"), 4);
  assert.equal(countAsked("I'll take a potion of healing for each of us.", "Potion of Healing", 3, "english"), 3);
  assert.equal(countAsked("I buy two healing potions.", "Potion of Healing", 4, "english"), 2);
  assert.equal(countAsked("Ich kaufe drei Fackeln.", "Fackel", 4, "german"), 3);
  for (const none of ["I buy a Potion of Healing.", "My four friends wait outside while I buy the potion of healing.", "Four of the lamps go out. I ask what the rope costs.", "I drink the potion of healing before all of us go in."]) {
    assert.equal(countAsked(none, "Potion of Healing", 4, "english"), null, none);
  }
});

await test("a purchase short of what the buyer asked for says so, and one that is whole does not", async () => {
  const { world, heroes } = await table();
  const sarn = heroes[0];
  const potion = { characterId: sarn.id, action: "buy", items: [{ item: "Potion of Healing", qty: 1 }] };
  model.script([
    reply({ calls: [call("purchase", potion), call("purchase", potion), call("purchase", potion)] }),
    reply({ calls: [call("purchase", potion)] }),
    reply({ text: "The apothecary wraps four phials in straw for Sarnivax." }),
  ]);
  await model.turn(world, "I buy a Potion of Healing for each of us, four in all, and pay from my purse.", sarn.id, sarn.userId);
  const answers = model.results(model.requests[1]).map((entry) => JSON.stringify(entry.result));
  assert.match(answers.at(-1), /ask for 4 of Potion of Healing and 3 are bought: send purchase again with qty 1/);
  assert.doesNotMatch(JSON.stringify(model.results(model.requests[2]).at(-1).result), /are bought/);
  assert.equal(world.sheet(sarn.id).equipment.find((line) => line.name === "Potion of Healing").qty, 4);
});

await test("a sale told as goods and coin apart is held with the server's price; a relic returned for its reward is not", async () => {
  const { world, heroes } = await table(["Ode"]);
  const [ode] = heroes;
  world.patch(ode.id, { equipment: [{ name: "Disguise Kit", qty: 1 }, { name: "Little Bag of Sand", qty: 1 }, { name: "The Lamp of Ibbeth", qty: 1 }] });
  model.script([
    reply({ calls: [
      call("remove_item", { characterId: ode.id, item: "Disguise Kit", reason: "Sold" }),
      call("remove_item", { characterId: ode.id, item: "Little Bag of Sand", reason: "Sold" }),
      call("modify_gold", { characterId: ode.id, delta: 10, reason: "Haggled at the market" }),
    ] }),
    reply({ calls: [call("purchase", { characterId: ode.id, action: "sell", items: [{ item: "Disguise Kit" }] })] }),
    reply({ text: "The stallkeeper offers twelve gold and five silver for the kit, and Ode takes it." }),
  ]);
  await model.turn(world, "I sell my disguise kit and my little bag of sand, haggling as I go.", ode.id, ode.userId);
  const answers = model.results(model.requests[1]).map((entry) => String(entry.result.error));
  assert.equal(answers.length, 3);
  assert.match(answers[0], /this is a sale, and purchase makes it in one call.*Disguise Kit: 12 gp 5 sp \(half its list price\)/);
  const after = world.sheet(ode.id);
  assert.equal(after.gold * 100 + after.copper, 300 * 100 + 1250);
  assert.ok(after.equipment.some((line) => line.name === "Little Bag of Sand"), "nothing left the pack unpaid");
  model.script([
    reply({ calls: [
      call("remove_item", { characterId: ode.id, item: "The Lamp of Ibbeth", reason: "Returned to the wardens" }),
      call("modify_gold", { characterId: ode.id, delta: 20, reason: "The wardens' thanks" }),
    ] }),
    reply({ text: "The wardens take back their lamp and press twenty gold into Ode's hand." }),
  ]);
  await model.turn(world, "I give the wardens their lamp back.", ode.id, ode.userId);
  assert.equal(world.sheet(ode.id).equipment.some((line) => line.name === "The Lamp of Ibbeth"), false);
  assert.equal(speaksOfSelling("Sold", "english"), true);
  assert.equal(speaksOfSelling("Ich verkaufe das Kit.", "german"), true);
  assert.equal(speaksOfSelling("A reward for the soldiers", "english"), false);
});

await test("a shop's name stocks its trade, and it sells what no list has", async () => {
  assert.ok(tradeOf("The Glasswright's stall", "curiosities"));
  assert.equal(tradeOf("Mother Ansel's", "general"), null);
  assert.equal(tradeOf("Gemma's General Store", "general"), null, "a keeper's name is no jeweller's sign");
  assert.equal(tradeOf("Gemma's", "general"), null);
  assert.equal(tradeOf("The Glass Owl Curiosities", "curiosities"), null, "a curiosity shop keeps its wonders");
  assert.equal(tradeOf("The Glass Anvil", "smith"), null, "a smith is a smith whatever the sign says");
  assert.equal(madeHere("The Glasswright's stall", "curiosities", "wide-mouthed glass jar"), true);
  assert.equal(madeHere("The Glasswright's stall", "curiosities", "warhorse"), false);
  const shelf = stockPool("curiosities", false, "The Glasswright's stall").map((item) => item.name);
  assert.ok(shelf.some((name) => /Bottle/.test(name)) && shelf.some((name) => /Mirror/.test(name)), shelf.join("; "));
  assert.equal(shelf.some((name) => /Bag of Cheese|Abacus|Clamor/.test(name)), false);
  const { world, heroes } = await table(["Wren"]);
  const opened = await world.invoke("open_shop", { name: "The Glasswright's stall", kind: "curiosities", size: "city" });
  assert.equal(opened.ok, true, opened.error);
  const ai = await aiEngine(world);
  const jar = await ai.invoke("purchase", { characterId: heroes[0].id, action: "buy", shop: "The Glasswright's stall", item: "Wide-mouthed glass jar", price: 3 });
  assert.equal(jar.ok, true, jar.error);
  assert.ok(world.sheet(heroes[0].id).equipment.some((line) => line.name === "Wide-mouthed glass jar"));
  assert.equal(world.sheet(heroes[0].id).gold, 297);
});

model.close();
finish();
