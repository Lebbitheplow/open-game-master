// The party as a thing in its own right: the shared pack, the common purse,
// the marching order and banked experience.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const {
  addStashRow,
  describeParty,
  emptyParty,
  MAX_PARTY_ITEMS,
  moveInMarchingOrder,
  normalizeParty,
  partyWeight,
  reconcileMarchingOrder,
  splitBankedXp,
} = await import("../src/lib/dm/party-logic.ts");
const { computeStashMove, NO_STASH_MOVE, stashNote, stashThings } = await import("../src/lib/dm/party-stash-logic.ts");
const { addRowMath } = await import("../src/lib/dm/mutation-math.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("an empty party is empty, not undefined", () => {
  const party = emptyParty();
  assert.equal(party.copper, 0);
  assert.deepEqual(party.inventory, []);
  assert.equal(party.bankedXp, 0);
});

const row = (name, qty = 1, more = {}) => ({ name, qty, ...more });
const pack = (...rows) => rows.reduce(addStashRow, []);
const holder = (equipment = [], more = {}) => ({ id: "kara", name: "Kara", equipment, gold: 0, copper: 0, ...more });
const move = (who, stash, part) => computeStashMove(who, { inventory: [], copper: 0, ...stash }, { ...NO_STASH_MOVE, ...part });

test("the same thing merges instead of making a second row", () => {
  const inventory = pack(row("Rope (50 ft.)"), row("rope (50 ft.)", 2));
  assert.equal(inventory.length, 1);
  assert.equal(inventory[0].qty, 3);
});

test("an unidentified item never merges with a known one of the same name", () => {
  const inventory = pack(row("Iron ring"), row("Iron ring", 1, { identified: false }));
  assert.equal(inventory.length, 2);
  assert.equal(inventory.filter((item) => item.identified === false).length, 1);
});

test("the pack has a ceiling, and a swap at it still goes through", () => {
  const inventory = Array.from({ length: MAX_PARTY_ITEMS }, (_, index) => row(`thing ${index}`));
  const full = move(holder([row("one more")]), { inventory }, { put: [row("one more")] });
  assert.equal(full.tool.retry, true);
  assert.match(full.key, /shared pack is full/);
  const swap = move(holder([row("one more")]), { inventory }, { put: [row("one more")], take: [row("thing 3")] });
  assert.equal(swap.inventory.length, MAX_PARTY_ITEMS);
});

test("one line of the pack never passes what it can keep, where the rest would be lost on the next read", () => {
  const over = move(holder([row("Arrow", 20)]), { inventory: [row("Arrow", 9990)] }, { put: [row("Arrow", 20)] });
  assert.match(over.key, /cannot hold any more/);
});

test("taking removes part of a stack, or the row", () => {
  const some = move(holder(), { inventory: [row("Torch", 5)] }, { take: [row("torch", 2)] });
  assert.deepEqual(some.inventory, [row("Torch", 3)]);
  assert.deepEqual(some.sheet.equipment, [row("Torch", 2)]);
  const all = move(holder(some.sheet.equipment), { inventory: some.inventory }, { take: [row("Torch", 3)] });
  assert.deepEqual(all.inventory, []);
  assert.deepEqual(all.sheet.equipment, [row("Torch", 5)]);
});

test("more than there is, on either side, moves nothing and says which", () => {
  assert.equal(move(holder(), {}, { take: [row("ladder")] }).tool.refused, "rules");
  assert.match(move(holder([row("Rope")]), {}, { put: [row("Rope", 2)] }).key, /no longer carries/);
  // Named twice, the two lines add up.
  assert.match(move(holder([row("Rope", 2)]), {}, { put: [row("Rope", 2), row("Rope", 1)] }).key, /no longer carries/);
  const poor = move(holder([], { gold: 1, copper: 20 }), {}, { putCp: 121 });
  assert.equal(poor.cp, 120);
  assert.equal(move(holder(), { copper: 50 }, { takeCp: 51 }).cp, 50);
});

test("a line picked by its place is the one that moves when two share a name", () => {
  const infusion = { name: "Enhanced Weapon", by: "zed", byName: "Zed", level: 2, at: 5 };
  const swords = [row("Longsword"), row("Longsword", 1, { infusion })];
  const put = move(holder(swords), {}, { put: [{ name: "Longsword", qty: 1, row: 1 }] });
  assert.deepEqual(put.inventory[0].infusion, infusion);
  assert.deepEqual(put.sheet.equipment, [swords[0]]);
  // A place that holds something else by now falls back to the name.
  const moved = move(holder([row("Rope"), swords[0]]), {}, { put: [{ name: "Longsword", qty: 1, row: 0 }] });
  assert.deepEqual(moved.inventory, [swords[0]]);
});

test("what a thing is goes in and comes out with it; how it was worn does not", () => {
  const wand = row("Wand of Webs", 1, { slug: "wand-of-webs", charges: 2, attuned: true, equipped: true, growth: { count: 3, stage: 1 }, enhancements: [{ id: "e1", name: "Keen" }] });
  const put = move(holder([wand]), {}, { put: [row("Wand of Webs")] });
  const kept = normalizeParty(JSON.parse(JSON.stringify({ inventory: put.inventory }))).inventory;
  assert.deepEqual(kept, [{ name: "Wand of Webs", qty: 1, slug: "wand-of-webs", charges: 2, growth: { count: 3, stage: 1 }, enhancements: [{ id: "e1", name: "Keen" }], attunedBy: "kara" }]);
  // Back in the hands still attuned to it, it is attuned; in another's it is not.
  assert.equal(move(holder(), { inventory: kept }, { take: [row("Wand of Webs")] }).sheet.equipment[0].attuned, true);
  assert.equal(move(holder([], { id: "bren", name: "Bren" }), { inventory: kept }, { take: [row("Wand of Webs")] }).sheet.equipment[0].attuned, undefined);
});

test("a field of a stored line that does not read is dropped alone", () => {
  const [item] = normalizeParty({ inventory: [{ name: "Wand", qty: 1, charges: "many", slug: "wand", equipped: true }] }).inventory;
  assert.deepEqual(item, { name: "Wand", qty: 1, slug: "wand" });
});

test("a marked thing never joins a plain one of its name", () => {
  const ring = { storedSpells: [{ spell: "Bless", level: 1 }] };
  assert.equal(pack(row("Ring"), row("Ring", 1, ring)).length, 2);
  assert.equal(addRowMath([row("Longsword")], row("Longsword", 1, { infusion: { name: "x" } })).length, 2);
  assert.equal(addRowMath([row("Longsword", 1, { attuned: false })], row("Longsword")).length, 1);
});

test("a cursed item its bearer is attuned to does not go in", () => {
  const axe = row("Berserker Axe", 1, { attuned: true });
  assert.match(move(holder([axe]), {}, { put: [row("Berserker Axe")] }).key, /is cursed/);
  assert.ok(move(holder([row("Berserker Axe")]), {}, { put: [row("Berserker Axe")] }).inventory);
});

test("things and coins both ways are one move, and one line", () => {
  const both = move(holder([row("Rope", 3)], { gold: 5 }), { inventory: [row("Lantern")], copper: 1000 }, { put: [row("Rope", 2)], putCp: 200, take: [row("Lantern")], takeCp: 50 });
  assert.deepEqual(both.sheet, { equipment: [row("Rope"), row("Lantern")], gold: 3, copper: 50 });
  assert.equal(both.copper, 1150);
  assert.equal(stashNote("Kara", stashThings(both.put, 200), stashThings(both.took, 50)), "Kara puts Rope x2, 2 gp in the party stash and takes Lantern, 5 sp.");
});

test("the pack's weight is reported, not enforced", () => {
  const inventory = pack(row("Anvil", 2, { weight: 50 }));
  assert.equal(partyWeight(inventory), 100);
  assert.equal(partyWeight([{ name: "Feather", qty: 1 }]), 0);
});

test("the marching order never names someone who left", () => {
  const order = reconcileMarchingOrder(["a", "b", "c"], ["b", "c", "d"]);
  assert.deepEqual(order, ["b", "c", "d"]);
});

test("a new character joins the back of the line", () => {
  assert.deepEqual(reconcileMarchingOrder(["a"], ["a", "b"]), ["a", "b"]);
});

test("moving in the order swaps, and stops at the ends", () => {
  assert.deepEqual(moveInMarchingOrder(["a", "b", "c"], "b", "up"), ["b", "a", "c"]);
  assert.deepEqual(moveInMarchingOrder(["a", "b", "c"], "a", "up"), ["a", "b", "c"]);
  assert.deepEqual(moveInMarchingOrder(["a", "b", "c"], "c", "down"), ["a", "b", "c"]);
  // Someone not in the order is left alone rather than appended.
  assert.deepEqual(moveInMarchingOrder(["a"], "z", "up"), ["a"]);
});

test("banked XP splits with the remainder to the first share", () => {
  const split = splitBankedXp(100, 3);
  assert.deepEqual(split.each, [34, 33, 33]);
  assert.equal(split.spent, 100);
  assert.equal(split.each.reduce((a, b) => a + b, 0), 100);
});

test("an unreadable party record reads as an empty one", () => {
  assert.deepEqual(normalizeParty(null), emptyParty());
  assert.deepEqual(normalizeParty("nonsense"), emptyParty());
  assert.equal(normalizeParty({ copper: -5 }).copper, 0);
});

test("the prompt block is empty until the party has something to say", () => {
  assert.equal(describeParty(emptyParty(), String, () => "x"), "");
});

test("the prompt block names what is actually set", () => {
  const party = {
    ...emptyParty(),
    location: "The Broken Oar",
    copper: 342,
    inventory: [{ name: "Rope", qty: 2 }],
    marchingOrder: ["a", "b"],
  };
  const block = describeParty(party, (copper) => `${copper} copper`, (id) => id.toUpperCase());
  assert.match(block, /The Broken Oar/);
  assert.match(block, /342 copper/);
  assert.match(block, /Rope x2/);
  assert.match(block, /A, B/);
});

console.log(`party: ${passed} tests passed`);
