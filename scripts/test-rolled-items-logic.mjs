// Magic items on enemies, step 2 (issue 1500), the rule: who may be found
// with something nobody placed on it, how often, how rare a thing, and
// which. The ruling: "Random items, rolled at spawn and capped by the
// party's level and the creature's challenge rating, from the rarity the
// catalog already records. At levels 1 to 4: common items only, rarely, and
// only on leaders."
//
// No database and no content pack: what is rolled here is what a server
// with no pack rolls.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { ROLLED_ITEM_CAPS, drawItem, inHand, inPack, rolledCap, rollsAnItem } = await import("../src/lib/dm/rolled-items-logic.ts");
const { itemRole } = await import("../src/lib/dm/carried-logic.ts");
const { WONDERS, partyTier } = await import("../src/lib/dm/hoard-logic.ts");
const { magicItemValue } = await import("../src/lib/srd/magic-item-value.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const scimitar = { name: "Scimitar", toHit: 5, damage: "1d6+3", type: "slashing", mode: "melee", reach: 5 };
const crossbow = { name: "Light Crossbow", toHit: 4, damage: "1d8+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const bite = { name: "Bite", toHit: 4, damage: "2d4+2", type: "piercing", mode: "melee", reach: 5 };
const block = (more = {}) => ({ ac: 15, maxHp: 40, dexMod: 2, speed: "30 ft.", type: "humanoid", attacks: [scimitar, crossbow], traits: [], resist: "", immune: "", vulnerable: "", conditionImmune: "", cr: 2, xp: 450, ...more });
const leader = (more) => ({ stats: block(more), leads: true, fresh: true });
const one = (more) => ({ stats: block(more), leads: false, fresh: true });
// The lots a test hands over, in the order they are asked for; each is
// checked against the sides it was asked of.
function lots(...script) {
  const asked = [];
  const lot = (sides) => {
    asked.push(sides);
    const next = script.shift();
    assert.ok(next !== undefined, `an unscripted lot of ${sides}`);
    assert.ok(next < sides, `lot ${next} of ${sides}`);
    return next;
  };
  return { lot, asked, left: () => script.length };
}

test("the table is the ruling's first row, and never falls as the party rises", () => {
  assert.deepEqual(ROLLED_ITEM_CAPS[1], { rarity: "common", leader: 20, others: null });
  const order = ["common", "uncommon", "rare", "very rare"];
  for (const tier of [2, 3, 4]) {
    const row = ROLLED_ITEM_CAPS[tier];
    const before = ROLLED_ITEM_CAPS[tier - 1];
    assert.ok(order.indexOf(row.rarity) > order.indexOf(before.rarity), `tier ${tier} rarity`);
    assert.ok(row.leader < before.leader, `tier ${tier} leader`);
    assert.ok(row.others !== null && row.others > row.leader && (before.others === null || row.others < before.others), `tier ${tier} others`);
  }
  // The bands are the party's level as hoards read it: 1 to 4, 5 to 10, 11 to 16, 17 up.
  assert.deepEqual([1, 4, 5, 10, 11, 16, 17, 20].map((level) => partyTier([{ level }])), [1, 1, 2, 2, 3, 3, 4, 4]);
});

test("levels 1 to 4: a leader, rarely, a common thing; nobody else", () => {
  assert.deepEqual(rolledCap(leader(), 1), { rarity: "common", oneIn: 20 });
  assert.equal(rolledCap(one(), 1), null);
  // However strong the leader is.
  assert.deepEqual(rolledCap(leader({ cr: 12 }), 1), { rarity: "common", oneIn: 20 });
});

test("each later band lets the rest carry too, and a rarer thing", () => {
  assert.deepEqual(rolledCap(leader({ cr: 6 }), 2), { rarity: "uncommon", oneIn: 6 });
  assert.deepEqual(rolledCap(one({ cr: 6 }), 2), { rarity: "uncommon", oneIn: 20 });
  assert.deepEqual(rolledCap(leader({ cr: 12 }), 3), { rarity: "rare", oneIn: 4 });
  assert.deepEqual(rolledCap(one({ cr: 12 }), 3), { rarity: "rare", oneIn: 12 });
  assert.deepEqual(rolledCap(leader({ cr: 18 }), 4), { rarity: "very rare", oneIn: 3 });
  assert.deepEqual(rolledCap(one({ cr: 18 }), 4), { rarity: "very rare", oneIn: 10 });
});

test("the creature's own challenge rating holds the rarity down, never the chance", () => {
  // A goblin beside a lich carries a goblin's things.
  assert.deepEqual(rolledCap(one({ cr: 0.25 }), 4), { rarity: "common", oneIn: 10 });
  assert.deepEqual(rolledCap(one({ cr: 4 }), 3), { rarity: "common", oneIn: 12 });
  assert.deepEqual(rolledCap(leader({ cr: 5 }), 4), { rarity: "uncommon", oneIn: 3 });
  assert.deepEqual(rolledCap(leader({ cr: 10 }), 3), { rarity: "uncommon", oneIn: 4 });
  assert.deepEqual(rolledCap(leader({ cr: 11 }), 4), { rarity: "rare", oneIn: 3 });
  // And the party's level holds a strong creature's down.
  assert.deepEqual(rolledCap(leader({ cr: 20 }), 2), { rarity: "uncommon", oneIn: 6 });
});

test("who is never rolled for", () => {
  // One its author placed anything on: the author's word wins.
  assert.equal(rolledCap(leader({ carried: [{ name: "Bag of Holding" }] }), 4), null);
  // One come back from an earlier fight, a Cast NPC, a character from a sheet.
  assert.equal(rolledCap({ ...leader(), fresh: false }, 4), null);
  // One with no pockets, as for a purse (hoard-logic.ts carriesCoin).
  for (const type of ["beast", "ooze", "construct", "plant", "elemental", "monstrosity"]) {
    assert.equal(rolledCap(leader({ type }), 4), null, type);
  }
  for (const type of ["humanoid", "giant", "dragon", "fiend", "fey", "undead"]) {
    assert.notEqual(rolledCap(leader({ type }), 4), null, type);
  }
});

test("what it would use: a Potion of Healing at every rarity, and its own weapons at the bonus the rarity means", () => {
  assert.deepEqual(inHand(block(), "common"), [{ name: "Potion of Healing" }]);
  assert.deepEqual(inHand(block(), "uncommon"), [{ name: "Potion of Healing" }, { name: "Scimitar +1" }, { name: "Light Crossbow +1" }]);
  assert.deepEqual(inHand(block(), "rare"), [{ name: "Potion of Healing" }, { name: "Scimitar +2" }, { name: "Light Crossbow +2" }]);
  assert.deepEqual(inHand(block(), "very rare"), [{ name: "Potion of Healing" }, { name: "Scimitar +3" }, { name: "Light Crossbow +3" }]);
  // Teeth are no weapon to hand anybody, and a weapon named twice is one.
  assert.deepEqual(inHand(block({ attacks: [bite] }), "rare"), [{ name: "Potion of Healing" }]);
  assert.deepEqual(inHand(block({ attacks: [scimitar, { ...scimitar, name: "Scimitar (off hand)" }] }), "uncommon"), [{ name: "Potion of Healing" }, { name: "Scimitar +1" }]);
  // Each is what step 1 would put to use, by its own reading.
  for (const rarity of ["common", "uncommon", "rare", "very rare"]) {
    for (const item of inHand(block(), rarity)) {
      assert.notEqual(itemRole(item).role, "carried", item.name);
    }
  }
});

test("a creature whose own weapon is that good already is not found with another like it", () => {
  const vila = { ...block(), attacks: [{ name: "+1 Shortsword", toHit: 9, damage: "1d6+6", type: "piercing", mode: "melee", reach: 5 }] };
  assert.deepEqual(inHand(vila, "uncommon"), [{ name: "Potion of Healing" }]);
  assert.deepEqual(inHand(vila, "rare"), [{ name: "Potion of Healing" }, { name: "Shortsword +2" }]);
});

test("what it would only carry, with no content pack: the hoards' own list, by its rarity", () => {
  const names = (rarity) => inPack([], rarity).map((item) => item.name);
  for (const rarity of ["uncommon", "rare", "very rare"]) {
    assert.deepEqual(names(rarity), WONDERS.filter((wonder) => wonder.rarity === rarity).map((wonder) => wonder.name), rarity);
    assert.ok(names(rarity).length > 3, rarity);
  }
  // No pack has a common thing but the potion, which is in the hand.
  assert.deepEqual(names("common"), []);
});

test("a catalog row is read by the rarity it records, and one it does not price is never rolled", () => {
  const catalog = [
    { name: "Candle of the Deep", rarity: "common", category: "wondrous item" },
    { name: "Cloak of Many Fashions", rarity: "Common", category: "wondrous item" },
    { name: "Bag of Holding", rarity: "uncommon", category: "wondrous item" },
    { name: "Cloak of Protection", rarity: "uncommon", category: "wondrous item" },
    { name: "Flame Tongue", rarity: "rare", category: "weapon (any sword)" },
    { name: "Vorpal Sword", rarity: "legendary", category: "weapon (any sword that deals slashing damage)" },
    { name: "Orb of Dragonkind", rarity: "artifact", category: "wondrous item" },
    { name: "Weapon, +1, +2, or +3", rarity: "uncommon (+1), rare (+2), or very rare (+3)", category: "weapon (any)" },
    { name: "Armor +1, +2, or +3", rarity: "common", category: "armor" },
    { name: "Weapon +3", rarity: "uncommon", category: "weapon" },
    { name: "Belt of Giant Strength", rarity: "varies", category: "wondrous item" },
    { name: "Potion of Healing", rarity: "varies", category: "potion" },
    { name: "Spell Scroll", rarity: "varies", category: "scroll" },
    { name: "Mossglass Charm", slug: "homebrew:abc", rarity: "common", category: "homebrew", source: "homebrew" },
    { name: "Nameless Trinket", slug: "homebrew:def", rarity: "", category: "homebrew", source: "homebrew" },
  ];
  // Common: the pack's two and the table's own, which keeps its entry.
  assert.deepEqual(inPack(catalog, "common"), [{ name: "Candle of the Deep" }, { name: "Cloak of Many Fashions" }, { name: "Mossglass Charm", slug: "homebrew:abc" }]);
  // Uncommon: the pack's, then the hoards' list, a shared name once.
  const uncommon = inPack(catalog, "uncommon").map((item) => item.name);
  assert.deepEqual(uncommon.slice(0, 2), ["Bag of Holding", "Cloak of Protection"]);
  assert.equal(uncommon.filter((name) => name === "Cloak of Protection").length, 1);
  // Never: a legendary thing, an artifact, a rarity that varies, a base left to choice, a thing with no rarity.
  const all = ["common", "uncommon", "rare", "very rare"].flatMap((rarity) => inPack(catalog, rarity).map((item) => item.name));
  for (const name of ["Vorpal Sword", "Orb of Dragonkind", "Weapon, +1, +2, or +3", "Armor +1, +2, or +3", "Weapon +3", "Belt of Giant Strength", "Spell Scroll", "Nameless Trinket", "Flame Tongue"]) {
    assert.ok(!all.includes(name), name);
  }
  // The potion is in the hand, so it is not in the pack as well.
  assert.ok(!all.includes("Potion of Healing"));
  // Every row drawn is of the rarity asked, by the one reader of it.
  for (const rarity of ["common", "uncommon"]) {
    for (const row of catalog) {
      if (inPack(catalog, rarity).some((item) => item.name === row.name)) {
        assert.equal(magicItemValue(row)?.rarity, rarity, row.name);
      }
    }
  }
});

test("a rarity with nothing in it falls to the one under, and never rises", () => {
  const catalog = [{ name: "Candle of the Deep", rarity: "common", category: "wondrous item" }];
  // No uncommon row and no wonder would be odd; a pack of commons alone is not.
  assert.deepEqual(inPack(catalog, "common"), [{ name: "Candle of the Deep" }]);
  assert.deepEqual(inPack([], "common"), []);
  assert.ok(inPack(catalog, "uncommon").every((item) => item.name !== "Candle of the Deep"));
});

test("the chance is one lot, and the draw is a lot for the half and a lot for the thing", () => {
  const cap = { rarity: "uncommon", oneIn: 6 };
  const miss = lots(3);
  assert.equal(rollsAnItem(cap, miss.lot), false);
  assert.deepEqual(miss.asked, [6]);
  const hit = lots(0);
  assert.equal(rollsAnItem(cap, hit.lot), true);
  const hand = inHand(block(), "uncommon");
  const pack = inPack([], "uncommon");
  // The half it uses, then which.
  const used = lots(0, 1);
  assert.deepEqual(drawItem(hand, pack, used.lot), { name: "Scimitar +1" });
  assert.deepEqual(used.asked, [2, hand.length]);
  // The half it carries, then which.
  const kept = lots(1, 0);
  assert.deepEqual(drawItem(hand, pack, kept.lot), { name: pack[0].name });
  assert.deepEqual(kept.asked, [2, pack.length]);
  // One half empty: no lot for the half. One thing in it: no lot at all.
  const only = lots();
  assert.deepEqual(drawItem(inHand(block(), "common"), [], only.lot), { name: "Potion of Healing" });
  assert.deepEqual(only.asked, []);
  assert.equal(drawItem([], [], only.lot), null);
});

console.log(`test-rolled-items-logic: ${passed} tests passed`);
