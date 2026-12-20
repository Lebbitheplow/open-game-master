// Coin, as the stored sheets and the party record hold it.
//
// SRD 5.1: 1 pp = 10 gp, 1 gp = 2 ep = 10 sp = 100 cp. ODM stores a purse as
// whole gold plus 0 to 99 copper under it (src/lib/srd/currency.ts), so the
// true value is gold x 100 + copper and every write has to leave the copper
// inside 0 to 99 and the purse at or above empty.
//
// ODM's documented rule for modify_gold: a loss larger than the purse
// empties it and reports the shortfall rather than refusing (currency.ts
// addCopper, "the caller is told how much was short"). The paths that are a
// price being paid refuse instead and must leave the sheet as it was:
// purchase, the common purse's deposit and withdraw.
//
// Nothing here may create or destroy a coin: a hoard split by party_award
// reaches the sheets whole, and coin moved between a purse and the common
// purse leaves the party's total where it was.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-currency");
const { getParty, setParty } = await import("../src/lib/db/party.ts");
const { emptyParty } = await import("../src/lib/dm/party-logic.ts");

const { describeSheet } = await import("../src/lib/dm/prompt.ts");
const { coinCorrection, coinFields } = await import("../src/app/campaigns/[campaignId]/lead-edit-logic.ts");
const { maybeProposeItemChange } = await import("../src/lib/dm/proposal-intercept.ts");

const world = await openWorld();
const sheetRoute = await world.route("campaigns/[campaignId]/sheets/[sheetId]");
const heroes = [1, 2, 3, 4].map(() => world.addHero({ class: "fighter", level: 3 }));
// A player's own character: only those are staged as offers.
const playerHero = world.addHero({ user: world.addUser("nysa"), name: "Nysa", class: "rogue", level: 2 });
const [hero] = heroes;
const copperOf = (id) => {
  const sheet = world.sheet(id);
  return sheet.gold * 100 + sheet.copper;
};
const purse = (id, gold, copper = 0) => world.patch(id, { gold, copper });
const partyCopper = () => heroes.reduce((sum, entry) => sum + copperOf(entry.id), 0);
const act = (name, args) => world.invoke(name, { characterId: hero.id, reason: "test", ...args });
const wellFormed = () => {
  for (const entry of heroes) {
    const sheet = world.sheet(entry.id);
    assert.ok(Number.isInteger(sheet.gold) && sheet.gold >= 0, `gold ${sheet.gold}`);
    assert.ok(Number.isInteger(sheet.copper) && sheet.copper >= 0 && sheet.copper <= 99, `copper ${sheet.copper}`);
  }
};

// ---- denominations ----

// SRD 5.1, "Coinage", in copper.
const COIN = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };

await test("each denomination lands on the sheet at the SRD's rate", async () => {
  for (const [coin, worth] of Object.entries(COIN)) {
    for (const count of [1, 7, 23]) {
      purse(hero.id, 0, 0);
      const paid = await act("modify_gold", { delta: 1, coins: `${count} ${coin}` });
      assert.equal(paid.ok, true, paid.error);
      assert.equal(copperOf(hero.id), count * worth, `${count} ${coin}`);
      wellFormed();
    }
  }
});

await test("a mixed purse in the coins' codes adds up", async () => {
  const cases = [
    ["340 sp", 3400],
    ["2 pp 5 sp", 2050],
    ["1 pp 2 gp 3 ep 4 sp 5 cp", 1000 + 200 + 150 + 40 + 5],
  ];
  for (const [coins, worth] of cases) {
    purse(hero.id, 0, 0);
    await act("modify_gold", { delta: 1, coins });
    assert.equal(copperOf(hero.id), worth, coins);
  }
});

await test("coins written in a language's words are asked for again, never moved as the delta", async () => {
  for (const coins of ["340 silver", "50 mo", "50 pièces d'or", "50 monedas de oro", "50 Goldmünzen"]) {
    purse(hero.id, 10, 0);
    const refused = await act("modify_gold", { delta: 1, coins });
    assert.equal(refused.retry, true, coins);
    assert.match(refused.error, /pp, gp, ep, sp and cp/, coins);
    assert.equal(copperOf(hero.id), 1000, `${coins}: nothing moved`);
  }
});

// Play-test 2026-12-18: Qwen found "drei Kupfermünzen" and sent
// modify_gold delta 3 with the reason "Kara findet 3 Kupfermünzen": three
// gold went into the purse. A whole-gold delta whose reason names only a
// smaller (or larger) coin is asked for again in the coins' codes.
await test("a gold delta whose reason counts the same number in another coin is asked for again in that coin, and nothing moves", async () => {
  for (const [delta, reason, hint] of [
    [3, "Kara findet 3 Kupfermünzen", "+3 cp"],
    [3, "found 3 copper pieces", "+3 cp"],
    [3, "trouve 3 pièces d’argent", "+3 sp"],
    [3, "encuentra 3 monedas de plata", "+3 sp"],
    [-2, "2 Silberstücke als Trinkgeld", "-2 sp"],
    [1, "1 platinum coin from the altar", "+1 pp"],
    [5, "5 sp tip from the innkeeper", "+5 sp"],
    [-4, "pays the ferryman 4 silver.", "-4 sp"],
    [12, "12 alte Kupfermünzen aus dem Brunnen", "+12 cp"],
    [2, "2 Elektrumstücke", "+2 ep"],
  ]) {
    purse(hero.id, 10, 0);
    const refused = await act("modify_gold", { delta, reason });
    assert.equal(refused.retry, true, reason);
    assert.ok(refused.error.includes(`"${hint}"`), `${reason}: ${refused.error}`);
    assert.equal(copperOf(hero.id), 1000, `${reason}: nothing moved`);
  }
  for (const reason of ["Kara findet 3 Goldmünzen", "3 gold and 4 copper", "trouve 3 pièces d'or", "3 monedas de oro", "Belohnung des Hauptmanns", "test"]) {
    purse(hero.id, 10, 0);
    assert.equal((await act("modify_gold", { delta: 3, reason })).ok, true, reason);
    assert.equal(copperOf(hero.id), 1300, reason);
  }
  purse(hero.id, 10, 0);
  assert.equal((await act("modify_gold", { coins: "+3 cp", reason: "Kara findet 3 Kupfermünzen" })).ok, true);
  assert.equal(copperOf(hero.id), 1003);
});

// Read as any word of another metal anywhere in the reason, the check sent
// back gold that was right: a silver dagger bought for gold, "de l'argent"
// (French for money), and ten silver pieces sent as the one gold they are
// worth, with a hint of "+1 sp" that would have paid a tenth of it.
await test("a gold delta stands when its reason names another metal as a thing, a price or money: only the delta's own number counted in that coin is asked for again", async () => {
  for (const [delta, reason] of [
    [-2, "Bought a silver dagger"],
    [-3, "Silberschwert gekauft"],
    [-1, "Zimmer im Gasthaus zum Kupferkessel"],
    [3, "Kara trouve de l'argent sous le lit"],
    [5, "donne de l'argent au mendiant"],
    [1, "10 silver pieces from the purse"],
    [-1, "toll for two, 5 sp each"],
    [4, "sold the platinum ring"],
    [2, "paga con plata"],
    [3, "3 silver rings sold to the jeweller"],
    [13, "found 3 sp"],
  ]) {
    purse(hero.id, 10, 0);
    const moved = await act("modify_gold", { delta, reason });
    assert.equal(moved.ok, true, `${reason}: ${moved.error}`);
    assert.equal(copperOf(hero.id), 1000 + delta * 100, reason);
  }
});

// The same slip by the other door: party_award's purse is whole gold too.
await test("a party purse whose reason counts it in another coin is refused whole, the experience with it, and sent to modify_gold", async () => {
  const [first, second] = heroes;
  const xpOf = (id) => world.sheet(id).xp;
  for (const [gold, reason, hint] of [
    [3, "Die Gruppe findet 3 Kupfermünzen", '"+3 cp"'],
    [30, "each of them finds 15 silver pieces", '"+15 sp"'],
  ]) {
    purse(first.id, 10, 0);
    purse(second.id, 10, 0);
    const before = [xpOf(first.id), xpOf(second.id)];
    const refused = await world.invoke("party_award", { characterIds: [first.id, second.id], xp: 20, gold, reason });
    assert.equal(refused.retry, true, reason);
    assert.match(refused.error, /modify_gold/);
    assert.ok(refused.error.includes(hint), refused.error);
    assert.deepEqual([copperOf(first.id), copperOf(second.id)], [1000, 1000], "no coin moved");
    assert.deepEqual([xpOf(first.id), xpOf(second.id)], before, "and no experience was left awarded behind it");
  }
  purse(first.id, 10, 0);
  purse(second.id, 10, 0);
  const paid = await world.invoke("party_award", { characterIds: [first.id, second.id], gold: 30, reason: "the bandits' strongbox: 30 gold and a silver ring" });
  assert.equal(paid.ok, true, paid.error);
  assert.deepEqual([copperOf(first.id), copperOf(second.id)], [2500, 2500]);
});

await test("signed coins need no delta, and coins with no direction move nothing", async () => {
  purse(hero.id, 3, 40);
  assert.equal((await act("modify_gold", { coins: "-5 sp" })).ok, true);
  assert.equal(copperOf(hero.id), 290);
  assert.equal((await act("modify_gold", { coins: "+1 gp 5 sp" })).ok, true);
  assert.equal(copperOf(hero.id), 440);
  for (const args of [{ coins: "5 sp" }, { delta: 0, coins: "5 sp" }]) {
    const refused = await act("modify_gold", args);
    assert.equal(refused.retry, true);
    assert.match(refused.error, /does not say gain or spend/);
    assert.equal(copperOf(hero.id), 440, "nothing moved");
  }
  wellFormed();
});

await test("the GM's game state shows the whole purse, so silver is never read as nothing", () => {
  purse(hero.id, 0, 75);
  assert.match(describeSheet(world.sheet(hero.id), "Sam"), /Purse: 7 sp 5 cp/);
  purse(hero.id, 12, 0);
  assert.match(describeSheet(world.sheet(hero.id), "Sam"), /Purse: 12 gp/);
});

await test("an offer of coins says the coins, and accepting it moves those coins", async () => {
  purse(hero.id, 3, 40);
  const sheets = new Map(world.sheets().map((entry) => [entry.id, entry]));
  const offer = (args) =>
    maybeProposeItemChange({ ...world.campaign(), gameSettings: { ...world.campaign().gameSettings, inventoryApprovals: true } }, "", "modify_gold", JSON.stringify({ characterId: playerHero.id, reason: "test", ...args }), sheets);
  assert.match(offer({ coins: "5 sp" }).error, /does not say gain or spend/, "refused when offered, not when accepted");
  assert.match(offer({ delta: -1, coins: "5 silver" }).error, /pp, gp, ep, sp and cp/);
  assert.equal(offer({ delta: -1, coins: "5 sp" }).proposed, "Take 5 sp from Nysa");
});

// The check sat where the change is applied, so under item offers the player
// was shown "Give 3 gp to Nysa" for three copper, and accepting it was refused.
await test("a gold delta counted in another coin is refused when it is offered, not when the player accepts it", async () => {
  const sheets = new Map(world.sheets().map((entry) => [entry.id, entry]));
  const offer = (args) =>
    maybeProposeItemChange({ ...world.campaign(), gameSettings: { ...world.campaign().gameSettings, inventoryApprovals: true } }, "", "modify_gold", JSON.stringify({ characterId: playerHero.id, ...args }), sheets);
  const refused = offer({ delta: 3, reason: "Nysa findet 3 Kupfermünzen" });
  assert.equal(refused.retry, true, JSON.stringify(refused));
  assert.match(refused.error, /"\+3 cp".*No offer was made\.$/);
  assert.match(offer({ coins: "+3 cp", reason: "Nysa findet 3 Kupfermünzen" }).proposed, /3 cp/);
  assert.equal(offer({ delta: 3, reason: "Nysa findet 3 Goldmünzen" }).proposed, "Give 3 gold to Nysa");
});

await test("the lead's three coin fields read the purse and write back what they add up to", async () => {
  const sheet = { gold: 3, copper: 47 };
  assert.deepEqual(coinFields(sheet), { gold: 3, silver: 4, copper: 7 });
  assert.deepEqual(coinCorrection({ gold: "3", silver: "4", copper: "7" }, sheet), {}, "nothing changed, nothing sent");
  assert.deepEqual(coinCorrection({ gold: "3", silver: "9", copper: "7" }, sheet), { copper: 97 });
  assert.deepEqual(coinCorrection({ gold: "3", silver: "34", copper: "7" }, sheet), { gold: 6 });
  assert.deepEqual(coinCorrection({ gold: "", silver: "-2", copper: "x" }, sheet), { gold: 0, copper: 0 });
  // The correction route stores it and the purse stays well formed.
  purse(hero.id, 3, 47);
  world.signIn(world.owner);
  const saved = await sheetRoute.PATCH(
    new Request("http://test/", { method: "PATCH", body: JSON.stringify(coinCorrection({ gold: 3, silver: 34, copper: 7 }, world.sheet(hero.id))) }),
    { params: Promise.resolve({ campaignId: world.campaignId, sheetId: hero.id }) },
  );
  assert.equal(saved.status, 200);
  assert.equal(copperOf(hero.id), 647);
  wellFormed();
});

await test("a whole-gold change is worth 100 copper a piece, up and down", async () => {
  purse(hero.id, 10, 50);
  await act("modify_gold", { delta: 5 });
  assert.deepEqual([world.sheet(hero.id).gold, world.sheet(hero.id).copper], [15, 50]);
  await act("modify_gold", { delta: -15 });
  assert.deepEqual([world.sheet(hero.id).gold, world.sheet(hero.id).copper], [0, 50]);
});

await test("spending in copper borrows from the gold above it and leaves the remainder well formed", async () => {
  purse(hero.id, 3, 5);
  await act("modify_gold", { delta: -1, coins: "8 cp" });
  assert.deepEqual([world.sheet(hero.id).gold, world.sheet(hero.id).copper], [2, 97]);
  await act("modify_gold", { delta: -1, coins: "19 sp 7 cp" });
  assert.deepEqual([world.sheet(hero.id).gold, world.sheet(hero.id).copper], [1, 0]);
  wellFormed();
});

// The ruling of 2026-12-07 on audit finding A7: nobody at a table pays 50 gp
// out of 5. The AI's spend past the purse is refused with nothing taken, as
// purchase refuses it; coin that is taken, not paid, is sent as what is there.
await test("The GM's spend a purse cannot cover is refused and takes nothing; what the purse holds can be paid or taken, and coin is still gained", async () => {
  const { aiEngine } = await import("./lib/enforce-narrator.mjs");
  const ai = await aiEngine(world);
  const pay = (args) => ai.invoke("modify_gold", { characterId: hero.id, reason: "the bridge toll", ...args });
  purse(hero.id, 5, 0);
  const toll = await pay({ delta: -50 });
  assert.equal(toll.ok, false, JSON.stringify(toll));
  assert.equal(toll.refused, "rules", JSON.stringify(toll));
  assert.match(toll.error, /has 5 gp and cannot pay 50 gp\. Nothing changed\./);
  assert.match(toll.error, /send the 5 gp they have/);
  assert.equal(copperOf(hero.id), 500, "the purse was emptied for a toll it could not pay");
  const coins = await pay({ delta: -1, coins: "-6 gp" });
  assert.equal(coins.refused, "rules", JSON.stringify(coins));
  assert.equal(copperOf(hero.id), 500);
  // What is there can be paid, or taken to the last coin.
  assert.equal((await pay({ delta: -3 })).ok, true);
  assert.equal(copperOf(hero.id), 200);
  assert.equal((await pay({ delta: -2, reason: "the cutpurse takes it all" })).ok, true);
  assert.equal(copperOf(hero.id), 0);
  assert.equal((await pay({ delta: 10, reason: "the reward" })).ok, true);
  assert.equal(copperOf(hero.id), 1000);
  wellFormed();
});

await test("ODM's rule at the console: a loss larger than the purse empties it, reports the shortfall, and never goes below nothing", async () => {
  purse(hero.id, 30, 40);
  const lost = await act("modify_gold", { delta: -100 });
  assert.equal(lost.ok, true);
  assert.equal(copperOf(hero.id), 0);
  assert.ok(lost.result.short);
  // The result says so in words the GM tells from (audit of 2026-12-06, A7):
  // "ok" with a purse of 0 was told as the toll paid in full.
  assert.match(lost.result.note, /purse held only 30 gp 4 sp: /, lost.result.note);
  assert.match(lost.result.note, new RegExp(`${lost.result.short} of it was not paid`), lost.result.note);
  assert.match(lost.result.note, /coming up short/);
  // A loss the purse covers carries no such note.
  purse(hero.id, 30, 0);
  const paid = await act("modify_gold", { delta: -5 });
  assert.equal(paid.result.note, undefined);
  assert.equal(copperOf(hero.id), 2500);
  purse(hero.id, 0, 0);
  const again = await act("modify_gold", { delta: -1, coins: "1 cp" });
  assert.equal(copperOf(hero.id), 0);
  assert.ok(again.ok === false || again.result.short);
  wellFormed();
});

await test("a change of nothing is refused", async () => {
  purse(hero.id, 12, 0);
  assert.equal((await act("modify_gold", { delta: 0 })).ok, false);
  assert.equal(copperOf(hero.id), 1200);
});

await test("A purse holds at most 1,000,000 gold (createSheetSchema and patchSheetSchema).", async () => {
  purse(hero.id, 999999, 0);
  await act("modify_gold", { delta: 100000 });
  const held = world.sheet(hero.id).gold;
  purse(hero.id, 0, 0);
  assert.ok(held <= 1000000, `the purse holds ${held} gold`);
});

// ---- a price paid ----

const pack = (equipment) => world.patch(hero.id, { equipment });
const held = (name) => world.sheet(hero.id).equipment.find((item) => item.name === name)?.qty ?? 0;

await test("a purchase moves the gold and the goods together", async () => {
  purse(hero.id, 50, 0);
  pack([]);
  const bought = await act("purchase", { item: "Rope", price: 1, qty: 3, action: "buy" });
  assert.equal(bought.ok, true, bought.error);
  assert.equal(world.sheet(hero.id).gold, 47);
  assert.equal(held("Rope"), 3);
});

await test("a purchase the purse cannot cover is refused, to the last gold piece, and nothing moves", async () => {
  purse(hero.id, 29, 99);
  pack([{ name: "Torch", qty: 1 }]);
  const refused = await act("purchase", { item: "Longsword", price: 15, qty: 2, action: "buy" });
  assert.equal(refused.ok, false);
  assert.equal(copperOf(hero.id), 2999);
  assert.deepEqual(world.sheet(hero.id).equipment.map((item) => item.name), ["Torch"]);
  purse(hero.id, 30, 0);
  assert.equal((await act("purchase", { item: "Longsword", price: 15, qty: 2, action: "buy" })).ok, true);
  assert.equal(copperOf(hero.id), 0);
});

await test("selling what is not carried is refused and pays nothing", async () => {
  purse(hero.id, 5, 0);
  pack([{ name: "Torch", qty: 1 }]);
  const refused = await act("purchase", { item: "Crown", price: 500, qty: 1, action: "sell" });
  assert.equal(refused.ok, false);
  assert.equal(copperOf(hero.id), 500);
  assert.equal(held("Torch"), 1);
});

await test("a sale pays the price for each one sold", async () => {
  purse(hero.id, 0, 0);
  pack([{ name: "Gem", qty: 5 }]);
  const sold = await act("purchase", { item: "Gem", price: 10, qty: 2, action: "sell" });
  assert.equal(sold.ok, true, sold.error);
  assert.equal(world.sheet(hero.id).gold, 20);
  assert.equal(held("Gem"), 3);
});

await test("selling more of an item than the character holds is refused, and nothing is paid", async () => {
  purse(hero.id, 0, 0);
  pack([{ name: "Gem", qty: 2 }]);
  const sold = await act("purchase", { item: "Gem", price: 10, qty: 5, action: "sell" });
  const paid = world.sheet(hero.id).gold;
  assert.ok(sold.ok === false || paid === 20, `two gems at 10 gold each paid ${paid} gold`);
  // Refused means unchanged: the gems stay and no coin arrives.
  assert.equal(sold.ok, false);
  assert.equal(paid, 0);
  assert.equal(held("Gem"), 2);
  const two = await act("purchase", { item: "Gem", price: 10, qty: 2, action: "sell" });
  assert.equal(two.ok, true, two.error);
  assert.equal(world.sheet(hero.id).gold, 20);
  assert.equal(held("Gem"), 0);
});

// ---- a hoard split ----

await test("a hoard split by party_award reaches the sheets whole, whatever the remainder", async () => {
  for (const size of [1, 2, 3, 4]) {
    const sharers = heroes.slice(0, size);
    for (const hoard of [1, 2, 3, 7, 10, 100, 101, 999]) {
      heroes.forEach((entry) => purse(entry.id, 0, 0));
      const awarded = await world.invoke("party_award", {
        characterIds: sharers.map((entry) => entry.id),
        gold: hoard,
        reason: "test",
      });
      assert.equal(awarded.ok, true, awarded.error);
      assert.equal(partyCopper(), hoard * 100, `${hoard} gold between ${size}`);
      const shares = sharers.map((entry) => world.sheet(entry.id).gold);
      assert.ok(Math.max(...shares) - Math.min(...shares) <= size - 1, `${hoard} between ${size}: ${shares}`);
      assert.ok(shares.slice(1).every((share) => share === Math.floor(hoard / size)));
      wellFormed();
    }
  }
});

await test("an item in the spoils goes to one character, once", async () => {
  heroes.forEach((entry) => world.patch(entry.id, { equipment: [] }));
  await world.invoke("party_award", { characterIds: heroes.map((entry) => entry.id), item: "Silver Chalice", qty: 1, reason: "test" });
  const holders = heroes.filter((entry) => world.sheet(entry.id).equipment.some((item) => item.name === "Silver Chalice"));
  assert.deepEqual(holders.map((entry) => entry.id), [hero.id]);
});

await test("a share a character cannot take is reported, never counted as awarded", async () => {
  const before = world.sheet(hero.id);
  world.patch(hero.id, { equipment: [], abilities: { ...before.abilities, str: 1 } });
  const out = await world.invoke("party_award", { characterIds: [hero.id], xp: 10, item: "Plate Armor", qty: 1, reason: "test" });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.refused.length, 1, JSON.stringify(out.result));
  assert.ok(!out.result.awarded.includes("Plate Armor"), out.result.awarded);
  assert.ok(!world.sheet(hero.id).equipment.some((item) => item.name === "Plate Armor"));
  const nothing = await world.invoke("party_award", { characterIds: [hero.id], item: "Plate Armor", qty: 1, reason: "test" });
  assert.equal(nothing.ok, false);
  world.patch(hero.id, { abilities: before.abilities });
});

await test("an award of nothing to anyone is refused", async () => {
  assert.equal((await world.invoke("party_award", { characterIds: [hero.id], reason: "test" })).ok, false);
  assert.equal((await world.invoke("party_award", { characterIds: ["nobody"], gold: 50, reason: "test" })).ok, false);
});

// ---- the common purse and the shared pack ----

const everything = () => partyCopper() + getParty(world.campaignId).copper;
const stash = (args) => world.invoke("party_stash", { characterId: hero.id, reason: "test", ...args });

await test("coin put in the common purse leaves the character's, and the total stands", async () => {
  setParty(world.campaignId, emptyParty());
  heroes.forEach((entry) => purse(entry.id, 10, 0));
  purse(hero.id, 12, 34);
  const before = everything();
  assert.equal((await stash({ do: "deposit", coins: "5 gp 50 cp" })).ok, true);
  assert.equal(copperOf(hero.id), 1234 - 550);
  assert.equal(getParty(world.campaignId).copper, 550);
  assert.equal(everything(), before);
  assert.equal((await stash({ do: "withdraw", amount: 2 })).ok, true);
  assert.equal(copperOf(hero.id), 1234 - 550 + 200);
  assert.equal(everything(), before);
  wellFormed();
});

await test("a deposit the character cannot cover and a withdrawal the purse cannot cover are refused, with nothing moved", async () => {
  setParty(world.campaignId, { ...emptyParty(), copper: 300 });
  purse(hero.id, 1, 0);
  const before = everything();
  assert.equal((await stash({ do: "deposit", coins: "1 gp 1 cp" })).ok, false);
  assert.equal((await stash({ do: "withdraw", coins: "3 gp 1 cp" })).ok, false);
  assert.equal(copperOf(hero.id), 100);
  assert.equal(getParty(world.campaignId).copper, 300);
  assert.equal(everything(), before);
  assert.equal((await stash({ do: "deposit", amount: 0 })).ok, false);
});

await test("coins the common purse cannot read are asked for again, never moved as the amount", async () => {
  setParty(world.campaignId, emptyParty());
  purse(hero.id, 10, 0);
  for (const coins of ["5 silver", "5 mo", "5 pièces d'or"]) {
    const refused = await stash({ do: "deposit", coins, amount: 1 });
    assert.equal(refused.retry, true, coins);
    assert.match(refused.error, /pp, gp, ep, sp and cp/, coins);
  }
  assert.equal(copperOf(hero.id), 1000);
  assert.equal(getParty(world.campaignId).copper, 0);
});

await test("an item stowed in the shared pack and taken out again is counted once throughout", async () => {
  setParty(world.campaignId, emptyParty());
  pack([{ name: "Rope", qty: 3 }]);
  const count = () => held("Rope") + (getParty(world.campaignId).inventory.find((item) => item.name === "Rope")?.qty ?? 0);
  assert.equal((await stash({ do: "stow", name: "Rope", qty: 2 })).ok, true);
  assert.equal(held("Rope"), 1);
  assert.equal(count(), 3);
  // Asking for more than is held moves what there is, no more.
  assert.equal((await stash({ do: "stow", name: "Rope", qty: 9 })).ok, true);
  assert.equal(count(), 3);
  assert.equal((await stash({ do: "take", name: "Rope", qty: 50 })).ok, true);
  assert.equal(held("Rope"), 3);
  assert.equal(count(), 3);
  assert.equal((await stash({ do: "take", name: "Rope" })).ok, false);
  assert.equal((await stash({ do: "stow", name: "Anchor" })).ok, false);
  assert.equal(count(), 3);
});

await test("after every operation in this file each purse is whole gold and 0 to 99 copper", () => {
  wellFormed();
});

world.close();
finish();
