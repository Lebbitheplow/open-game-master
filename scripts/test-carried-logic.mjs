// Magic items on enemies, step 1 (issue 1500), the rule: what a picked item
// is to the creature that carries it, the attack line a +N weapon is written
// as, when the healing potion is drunk, and the line that says what the
// fallen leave. The ruling: "A +1 weapon is written into the attack line
// like the kit swaps. A healing potion is the engine's fallback for an enemy
// that is badly hurt. Anything with attunement, charges or spells is carried
// but never used, and drops when the enemy falls."
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { carriedLine, drinkLine, itemRole, potionToDrink, searchedBlock, withCarried, withoutCarried } = await import("../src/lib/dm/carried-logic.ts");
const { KIT_WEAPONS, flatModifier, kitAttackRow, kitNamed, weaponDie, withKitWeapon } = await import("../src/lib/dm/kit-logic.ts");
const { PLACED_BONUSES, PLACED_ITEMS_MAX, placedBonus, placedItems, withPlacedBonus } = await import("../src/lib/dm/placed-items-logic.ts");
const { normalizeTemplateExtras, describeExtras } = await import("../src/lib/dm/encounter-template-logic.ts");
const { remapExtras } = await import("../src/lib/workshop/fit-fight-logic.ts");
const { parseAttack } = await import("../src/lib/bestiary/attack-parse.ts");
const { weaponNamed } = await import("../src/lib/srd/weapons.ts");
const { BADLY_HURT } = await import("../src/lib/dm/morale-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

// A bandit captain's arms, near enough (SRD 5.1): a scimitar and a dagger
// it also throws, and a light crossbow.
const scimitar = { name: "Scimitar", toHit: 5, damage: "1d6+3", type: "slashing", mode: "melee", reach: 5 };
const crossbow = { name: "Light Crossbow", toHit: 4, damage: "1d8+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const bite = { name: "Bite", toHit: 4, damage: "2d4+2", type: "piercing", mode: "melee", reach: 5 };
const block = (more = {}) => ({ ac: 15, maxHp: 40, dexMod: 2, speed: "30 ft.", attacks: [scimitar, crossbow], traits: [], resist: "", immune: "", vulnerable: "", conditionImmune: "", cr: 2, xp: 450, ...more });

test("an item is a weapon, a potion or a thing carried, by what the catalog says of it", () => {
  for (const [name, bonus] of [["Longsword +1", 1], ["+2 Longsword", 2], ["Longsword, +3", 3]]) {
    const role = itemRole({ name });
    assert.equal(role.role, "weapon", name);
    assert.equal(role.weapon.name, "Longsword");
    assert.equal(role.bonus, bonus);
  }
  // The four healing potions, each by its own dice.
  for (const [name, heals] of [["Potion of Healing", "2d4+2"], ["Potion of Greater Healing", "4d4+4"], ["Potion of Superior Healing", "8d4+8"], ["Potion of Supreme Healing", "10d4+20"]]) {
    assert.deepEqual(itemRole({ name }), { role: "potion", heals }, name);
  }
  // Attunement, charges or spells: carried, whatever else the thing is.
  for (const name of ["Wand of Magic Missiles", "Ring of Protection", "Flame Tongue", "Staff of Healing", "Cloak of Protection", "Holy Avenger"]) {
    assert.deepEqual(itemRole({ name }), { role: "carried" }, name);
  }
  // Nor is a plain weapon, armour, another potion or a thing nobody knows put to use.
  // The catalog's own row for the whole family of magic weapons names none.
  for (const name of ["Longsword", "Plate +1", "Shield +1", "Potion of Fire Breath", "Bag of Holding", "The Baron's Signet", "Weapon, +1, +2, or +3", "Armor, +1, +2, or +3", "Vicious Weapon", "Arrow +1"]) {
    assert.deepEqual(itemRole({ name }), { role: "carried" }, name);
  }
  // A weapon with a bonus that asks for attunement stays in its scabbard.
  assert.deepEqual(itemRole({ name: "Sun Blade" }), { role: "carried" });
});

test("a workshop item is read by its own entry", () => {
  // Its own heal, its own weapon bonus on the base it names.
  assert.deepEqual(itemRole({ name: "Ashroot Tonic", slug: "homebrew:1", gear: { heals: "3d4" } }), { role: "potion", heals: "3d4" });
  const blade = itemRole({ name: "Cinder", slug: "homebrew:2", gear: { def: { requiresAttunement: false, base: { kind: "weapon", name: "Shortsword" }, weapon: { bonus: 1 } } } });
  assert.equal(blade.role, "weapon");
  assert.equal(blade.weapon.name, "Shortsword");
  assert.equal(blade.bonus, 1);
  // One that asks for attunement, or holds charges, is carried.
  assert.deepEqual(itemRole({ name: "Cinder", slug: "homebrew:3", gear: { def: { requiresAttunement: true, base: { kind: "weapon", name: "Shortsword" }, weapon: { bonus: 1 } } } }), { role: "carried" });
  assert.deepEqual(itemRole({ name: "Ashroot Tonic", slug: "homebrew:4", gear: { heals: "3d4", def: { requiresAttunement: false, charges: { max: 3 } } } }), { role: "carried" });
});

test("a +N weapon goes into the attack line for every weapon the kit swap covers", () => {
  assert.ok(KIT_WEAPONS.length >= 35, `only ${KIT_WEAPONS.length} weapons`);
  for (const entry of KIT_WEAPONS) {
    for (const bonus of [1, 2, 3]) {
      // The line itself: the bonus in the name and in both numbers, and
      // still a line a second reading reads the same.
      const row = kitAttackRow(entry, 4 + bonus, 2 + bonus, undefined, bonus);
      const read = parseAttack(row);
      assert.ok(read, `${entry.name} +${bonus}: ${row.desc} is no attack`);
      assert.equal(read.name, `${entry.name} +${bonus}`);
      assert.equal(weaponNamed(read.name), entry, "the name is still the weapon's, found as any name is");
      assert.deepEqual(parseAttack({ name: read.name, desc: row.desc }), read);
      // On a creature: the attack of the same kind is written over, with the
      // creature's own bonus and modifier and the weapon's on top.
      const own = entry.kind === "ranged" ? crossbow : scimitar;
      const placed = withCarried(block(), [{ name: `${entry.name} +${bonus}` }]);
      const written = placed.stats.attacks.find((attack) => attack.name === `${entry.name} +${bonus}`);
      assert.ok(written, `${entry.name} +${bonus} is in no attack: ${placed.stats.attacks.map((attack) => attack.name)}`);
      assert.equal(placed.armed, written.name);
      assert.equal(written.toHit, own.toHit + bonus, `${entry.name} to hit`);
      assert.equal(flatModifier(written.damage), flatModifier(own.damage) + bonus, `${entry.name} damage`);
      assert.ok(written.damage.replace(/\s+/g, "").startsWith(weaponDie(entry).dice), `${entry.name} die: ${written.damage}`);
      assert.equal(written.type, weaponDie(entry).type);
      assert.equal(written.magical, true, "a magic weapon's blow is magical");
      // Its place in the block kept, and the other attack untouched.
      assert.equal(placed.stats.attacks.length, 2);
      assert.equal(placed.stats.attacks.indexOf(written), entry.kind === "ranged" ? 1 : 0);
      assert.deepEqual(placed.stats.attacks[entry.kind === "ranged" ? 0 : 1], entry.kind === "ranged" ? scimitar : crossbow);
      assert.deepEqual(placed.stats.carried, [{ name: `${entry.name} +${bonus}`, use: "weapon" }]);
      // Nothing says a kit was drawn: this copy's name is its own.
      assert.equal(placed.stats.kit, undefined);
    }
  }
});

test("the creature's own weapon made magic keeps its place; the lines that name it name it still", () => {
  const dagger = { name: "Dagger", toHit: 5, damage: "1d4+3", type: "piercing", mode: "both", reach: 5, range: { normal: 20, long: 60 } };
  const captain = block({
    attacks: [scimitar, dagger],
    traits: ["Multiattack: The captain makes three melee attacks: two with its scimitar and one with its dagger."],
    routines: [[{ attack: "Scimitar", count: 2 }, { attack: "Dagger", count: 1 }]],
  });
  // The dagger is its second attack, and is the one a Dagger +1 is: not the
  // first melee weapon the kit's rule would find.
  const placed = withCarried(captain, [{ name: "Dagger +1" }]);
  assert.deepEqual(placed.stats.attacks.map((attack) => [attack.name, attack.toHit, attack.damage.replace(/\s+/g, "")]), [["Scimitar", 5, "1d6+3"], ["Dagger +1", 6, "1d4+4"]]);
  assert.deepEqual(placed.stats.attacks[1].range, { normal: 20, long: 60 });
  assert.deepEqual(placed.stats.routines, [[{ attack: "Scimitar", count: 2 }, { attack: "Dagger +1", count: 1 }]]);
  assert.match(placed.stats.traits[0], /one with its dagger \+1\./);
  // A giant's own dice are kept: its greatclub is still a giant's.
  const giant = block({ attacks: [{ name: "Greatclub", toHit: 8, damage: "3d8+5", type: "bludgeoning", mode: "melee", reach: 10 }] });
  assert.equal(withCarried(giant, [{ name: "Greatclub +1" }]).stats.attacks[0].damage.replace(/\s+/g, ""), "3d8+6");
});

test("a magic weapon handed to a creature whose own is magic already does not add up with it", () => {
  // A Vila's own, as its book prints it: the bonus is in both numbers.
  const vila = block({ attacks: [{ name: "+1 Shortsword", toHit: 9, damage: "1d6+6", type: "piercing", mode: "melee", reach: 5 }] });
  const better = withCarried(vila, [{ name: "Shortsword +2" }]).stats.attacks[0];
  assert.deepEqual([better.name, better.toHit, better.damage.replace(/\s+/g, "")], ["Shortsword +2", 10, "1d6+7"]);
  // One no better stays in its pack.
  const same = withCarried(vila, [{ name: "Shortsword +1" }]);
  assert.deepEqual(same.stats.attacks, vila.attacks);
  assert.deepEqual(same.stats.carried, [{ name: "Shortsword +1" }]);
  // A plain weapon from a kit takes the bonus away with the sword.
  const plain = withKitWeapon(vila, weaponNamed("Spear")).attacks[0];
  assert.deepEqual([plain.name, plain.toHit, plain.damage.replace(/\s+/g, "")], ["Spear", 8, "1d6+5"]);
  // And a text that names the sword it has arms nobody with a plain one.
  assert.deepEqual(kitNamed("It fights with a shortsword.", vila.attacks), []);
});

test("a weapon it cannot hold, and a second one, are carried", () => {
  // Teeth hold no sword.
  const wolf = withCarried(block({ attacks: [bite] }), [{ name: "Longsword +1" }]);
  assert.deepEqual(wolf.stats.attacks, [bite]);
  assert.equal(wolf.armed, null);
  assert.deepEqual(wolf.stats.carried, [{ name: "Longsword +1" }]);
  // An attack that does more than its die is the creature's own.
  const venom = { ...scimitar, riders: [{ dice: "2d6", type: "poison" }] };
  assert.deepEqual(withCarried(block({ attacks: [venom] }), [{ name: "Scimitar +1" }]).stats.attacks, [venom]);
  // One weapon in hand: the first that fits.
  const two = withCarried(block(), [{ name: "Longsword +1" }, { name: "Battleaxe +2" }, { name: "Longbow +1" }]);
  assert.deepEqual(two.stats.attacks.map((attack) => attack.name), ["Longsword +1", "Light Crossbow"]);
  assert.deepEqual(two.stats.carried, [{ name: "Longsword +1", use: "weapon" }, { name: "Battleaxe +2" }, { name: "Longbow +1" }]);
});

test("a copy armed from a kit that is handed a placed weapon holds that one, and no prize", () => {
  const armed = withKitWeapon(block(), weaponNamed("Spear"), true);
  assert.deepEqual(armed.kit, { weapon: "Spear", prize: true });
  const placed = withCarried(armed, [{ name: "Longsword +1" }]);
  assert.equal(placed.stats.attacks[0].name, "Longsword +1");
  assert.deepEqual(placed.stats.kit, { weapon: "Longsword +1" });
  assert.equal(placed.armed, "Longsword +1");
});

test("the form writes a picked weapon's bonus at the end of its name, where every reader finds it", () => {
  assert.equal(withPlacedBonus("Longsword", 1), "Longsword +1");
  assert.equal(withPlacedBonus("Longsword +1", 3), "Longsword +3");
  assert.equal(withPlacedBonus("Longsword +2", 0), "Longsword");
  assert.equal(withPlacedBonus("Crossbow, light", 2), "Crossbow, light +2");
  assert.equal(placedBonus("Longsword +2"), 2);
  assert.equal(placedBonus("Longsword"), 0);
  assert.equal(placedBonus("Wand of the War Mage, +1, +2, or +3"), 3, "a family row ends in a bonus too, and is no weapon (itemRole)");
  for (const bonus of PLACED_BONUSES) {
    const role = itemRole({ name: withPlacedBonus("Crossbow, light", bonus) });
    assert.deepEqual([role.role, role.weapon?.name, role.bonus], ["weapon", "Light Crossbow", bonus]);
  }
});

test("a block nobody placed anything on is the block it was", () => {
  const plain = block();
  const same = withCarried(plain, []);
  assert.equal(same.stats, plain);
  assert.equal(same.armed, null);
  assert.equal("carried" in same.stats, false);
});

test("the potion is drunk only by one badly hurt, and a drunk potion is gone", () => {
  const holder = (currentHp, more = {}) => ({ currentHp, maxHp: 40, stats: withCarried(block(), [{ name: "Potion of Healing" }, { name: "Wand of Magic Missiles" }]).stats, ...more });
  assert.equal(BADLY_HURT, 0.25);
  assert.equal(potionToDrink(holder(40)), null);
  assert.equal(potionToDrink(holder(21)), null, "bloodied is not badly hurt");
  assert.equal(potionToDrink(holder(11)), null, "a hit point over a quarter");
  assert.deepEqual(potionToDrink(holder(10)), { name: "Potion of Healing", use: "potion", heals: "2d4+2" });
  assert.equal(potionToDrink(holder(1))?.name, "Potion of Healing");
  assert.equal(potionToDrink(holder(0)), null, "the fallen drink nothing");
  // No potion, no drink: a wand heals nobody, and a creature with nothing has nothing.
  assert.equal(potionToDrink({ currentHp: 1, maxHp: 40, stats: withCarried(block(), [{ name: "Wand of Magic Missiles" }]).stats }), null);
  assert.equal(potionToDrink({ currentHp: 1, maxHp: 40, stats: block() }), null);
  // At the most its state lets it have, it keeps the potion.
  assert.equal(potionToDrink(holder(5), 5), null);
  // Drunk, it is off the block; the wand stays.
  const before = holder(5);
  const after = withoutCarried(before.stats, potionToDrink(before));
  assert.deepEqual(after.carried, [{ name: "Wand of Magic Missiles" }]);
  assert.equal(potionToDrink({ currentHp: 5, maxHp: 40, stats: after }), null, "one potion, one drink");
  // The last thing used up leaves no list behind.
  const only = withCarried(block(), [{ name: "Potion of Healing" }]).stats;
  assert.equal("carried" in withoutCarried(only, only.carried[0]), false);
  assert.equal(drinkLine("Bandit Captain", { name: "Potion of Healing" }, 7), "Bandit Captain drinks its Potion of Healing and regains 7 hit points.");
});

test("what the fallen carried is one line, and nothing when they carried nothing", () => {
  const captain = { displayName: "Bandit Captain", stats: withCarried(block(), [{ name: "Longsword +1" }, { name: "Wand of Magic Missiles" }]).stats };
  const goblin = { displayName: "Goblin 3, spear", stats: withCarried(block(), [{ name: "Potion of Healing" }]).stats };
  assert.equal(carriedLine([captain]), "Among the fallen: Bandit Captain carried Longsword +1, Wand of Magic Missiles. On no sheet: grant_item what a hero takes.");
  assert.equal(carriedLine([captain, { displayName: "Bandit 2", stats: block() }, goblin]), "Among the fallen: Bandit Captain carried Longsword +1, Wand of Magic Missiles; Goblin 3 carried Potion of Healing. On no sheet: grant_item what a hero takes.");
  assert.equal(carriedLine([{ displayName: "Bandit 2", stats: block() }]), null);
  assert.equal(carriedLine([]), null);
  // A block a spell changed still remembers what its own form carried.
  assert.match(carriedLine([{ displayName: "Bandit Captain", stats: { ...block({ attacks: [bite] }), polymorphedFrom: { stats: captain.stats } } }]), /Bandit Captain carried Longsword \+1/);
});

test("a foe whose things were told has them no longer, and swings a plain weapon of the kind it had", () => {
  const armed = withCarried(block(), [{ name: "Scimitar +2" }, { name: "Wand of Magic Missiles" }]).stats;
  assert.deepEqual(searchedBlock(armed).attacks.map((attack) => [attack.name, attack.toHit, attack.damage.replace(/\s+/g, ""), attack.magical]), [["Scimitar", 5, "1d6+3", undefined], ["Light Crossbow", 4, "1d8+2", undefined]]);
  assert.equal("carried" in searchedBlock(armed), false);
  // The prize of a kit is told once too, and the copy keeps a plain one.
  assert.deepEqual(searchedBlock(withKitWeapon(block(), weaponNamed("Longsword"), true)).kit, { weapon: "Longsword" });
  // Under a spell that changed it, it is its own block that is searched.
  assert.equal("carried" in searchedBlock({ ...block({ attacks: [bite] }), polymorphedFrom: { form: "Wolf", stats: armed } }).polymorphedFrom.stats, false);
  const plain = block();
  assert.equal(searchedBlock(plain), plain);
});

test("a plan keeps what was placed, slot by slot, through a save, a reading and a refit", () => {
  assert.deepEqual(placedItems([{ name: "  Longsword +1 " }, { name: "Cinder", slug: "homebrew:9" }, { name: "" }, null, "Wand", { name: "Longsword +1" }]), [{ name: "Longsword +1" }, { name: "Cinder", slug: "homebrew:9" }]);
  assert.equal(placedItems(Array.from({ length: 9 }, (_, index) => ({ name: `Thing ${index}` }))).length, PLACED_ITEMS_MAX);
  assert.deepEqual(placedItems("Longsword +1"), []);
  const extras = normalizeTemplateExtras({ overrides: [{ slot: 1, items: [{ name: "Longsword +1" }, { name: "Potion of Healing" }] }, { slot: 2, name: "Snik", hp: 3, items: [] }, { slot: 3, items: [{ name: "" }] }, { slot: 9, items: [{ name: "Wand of Magic Missiles" }] }] }, 4);
  // An override that only places items is kept; one that places none is as it was; a slot past the roster is dropped.
  assert.deepEqual(extras.overrides, [{ slot: 1, items: [{ name: "Longsword +1" }, { name: "Potion of Healing" }] }, { slot: 2, name: "Snik", hp: 3 }]);
  // Stored and read again, it is the same plan.
  assert.deepEqual(normalizeTemplateExtras(JSON.parse(JSON.stringify(extras)), 4), extras);
  // A plan from before this says nothing of items, and reads as it always did.
  const old = normalizeTemplateExtras({ overrides: [{ slot: 0, name: "Snik", hp: 3 }] }, 4);
  assert.deepEqual(old.overrides, [{ slot: 0, name: "Snik", hp: 3 }]);
  assert.equal(JSON.stringify(normalizeTemplateExtras({}, 4)).includes("items"), false);
  // Refitted to another party, the items go with their creature's new slot.
  assert.deepEqual(remapExtras(extras, (slot) => slot + 2).overrides[0], { slot: 3, items: [{ name: "Longsword +1" }, { name: "Potion of Healing" }] });
  // The plan's note, which the storyteller is also given as the fight starts, says nothing of them.
  assert.deepEqual(describeExtras(extras, [{ monster: "Bandit", count: 3 }, { monster: "Bandit Captain", count: 1 }]), []);
});

console.log(`test-carried-logic: ${passed} tests passed`);
