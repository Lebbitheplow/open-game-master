// Mixed and scavenged kit, and the prize (issue 1500, part 3), the rule:
// which weapons an author's text arms a kind with, the stat block line a
// drawn weapon is written as, who holds the prize, and the name a copy
// shows its weapon in. The ruling asks for every SRD weapon to go through
// the rewrite and come back the same; that is the first half of this file.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { KIT_WEAPONS, attackReplaced, drawKit, flatModifier, kitAttackRow, kitFor, kitName, kitNamed, prizeHandedOver, prizeOf, weaponDie, withKitWeapon } = await import(
  "../src/lib/dm/kit-logic.ts"
);
const { parseAttack } = await import("../src/lib/bestiary/attack-parse.ts");
const { SRD_WEAPONS, weaponNamed } = await import("../src/lib/srd/weapons.ts");
const { copyNamed, nameArrivals, unnumbered } = await import("../src/lib/dm/encounter-logic.ts");
const { attacksNamed } = await import("../src/lib/dm/preferred-attack-logic.ts");
const { tacticsLine } = await import("../src/lib/dm/tactics-logic.ts");
const { textKey } = await import("../src/lib/language/text-logic.ts");
const { seatIdentity } = await import("../src/lib/enemy-identity-logic.ts");
const { ribbonName } = await import("../src/lib/battlemap/initiative-rows.ts");
const { foeList } = await import("../src/lib/dm/recap-record-logic.ts");
const { foeNamedIn } = await import("../src/lib/dm/story-xp-logic.ts");
const { lexicalMatch } = await import("../src/lib/dm/waypoint-logic.ts");
const { hitDiseaseCondition } = await import("../src/lib/dm/hit-disease.ts");
const { freeName } = await import("../src/lib/dm/fight-removal-logic.ts");
const { namesSurvivor } = await import("../src/lib/dm/foe-carry-logic.ts");
const { monsterPlaceholder } = await import("../src/lib/placeholders.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const weapon = (name) => weaponNamed(name);
const names = (list) => list.map((entry) => entry.name);

// A goblin as its block prints it (SRD 5.1): a scimitar in hand, a shortbow.
const scimitar = { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 };
const shortbow = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const bite = { name: "Bite", toHit: 4, damage: "1d6+2", type: "piercing", mode: "melee", reach: 5 };
const block = (more = {}) => ({ ac: 15, maxHp: 7, dexMod: 2, speed: "30 ft.", attacks: [scimitar, shortbow], traits: [], resist: "", immune: "", vulnerable: "", conditionImmune: "", cr: 0.25, xp: 50, ...more });

test("every weapon of the table that rolls a die goes through the rewrite and comes back the same", () => {
  // The two rows that roll none are the only ones never handed out.
  assert.deepEqual(names(SRD_WEAPONS.filter((entry) => !KIT_WEAPONS.includes(entry))).sort(), ["Blowgun", "Net"]);
  assert.ok(KIT_WEAPONS.length >= 35, `only ${KIT_WEAPONS.length} weapons`);
  for (const entry of KIT_WEAPONS) {
    for (const [toHit, modifier] of [[4, 2], [3, 0], [1, -1], [9, 5]]) {
      const row = kitAttackRow(entry, toHit, modifier);
      assert.ok(row, entry.name);
      const read = parseAttack(row);
      assert.ok(read, `${entry.name}: ${row.desc} is no attack`);
      const die = weaponDie(entry);
      const properties = entry.properties ?? [];
      const thrown = entry.kind === "melee" && properties.includes("thrown") && entry.rangeFt;
      assert.equal(read.name, entry.name);
      // The creature's own attack bonus and damage modifier, the weapon's die.
      assert.equal(read.toHit, toHit, `${entry.name} to hit`);
      assert.equal(read.damage.replace(/\s+/g, ""), modifier ? `${die.dice}${modifier < 0 ? "-" : "+"}${Math.abs(modifier)}` : die.dice, `${entry.name} damage`);
      assert.equal(flatModifier(read.damage), modifier, `${entry.name} modifier`);
      assert.equal(read.type, die.type, `${entry.name} type`);
      // Its properties: in the hand or shot, how far it reaches, how far it flies.
      assert.equal(read.mode, entry.kind === "ranged" ? "ranged" : thrown ? "both" : "melee", `${entry.name} mode`);
      assert.equal(read.reach, entry.kind === "ranged" ? undefined : properties.includes("reach") ? 10 : 5, `${entry.name} reach`);
      assert.deepEqual(read.range, entry.rangeFt && (entry.kind === "ranged" || thrown) ? { normal: entry.rangeFt, long: entry.longRangeFt ?? entry.rangeFt * 2 } : undefined, `${entry.name} range`);
      // Nothing rides a plain weapon's blow.
      assert.equal(read.riders, undefined);
      assert.equal(read.onHit, undefined);
      assert.equal(read.magical, undefined);
      // The line is one a second pass reads the same (a block saved and read again).
      assert.deepEqual(parseAttack({ name: read.name, desc: row.desc }), read);
      // And the name it now has is the weapon's own, found as any name is.
      assert.equal(weaponNamed(read.name), entry);
    }
  }
});

test("a rewritten attack is still found by its new name, where preferred weapons look", () => {
  const armed = withKitWeapon(block({ tactics: "Spears, and the bows when they can." }), weapon("Spear"));
  assert.deepEqual(names(armed.attacks), ["Spear", "Shortbow"]);
  assert.deepEqual(names(attacksNamed("The spear first, then the shortbow.", armed.attacks)), ["Spear", "Shortbow"]);
  assert.deepEqual(names(attacksNamed("Shortbows from the ridge, spears when they close.", armed.attacks)), ["Shortbow", "Spear"]);
});

test("the weapons a text names: whole names, either number, first named first, and never one the block prints", () => {
  assert.deepEqual(names(kitNamed("Armed with what came to hand: clubs, spears, a few slings, and one longsword.", [scimitar, shortbow])), ["Club", "Spear", "Sling", "Longsword"]);
  // The block's own weapons are what every copy has: naming them is a preference, not kit.
  assert.deepEqual(names(kitNamed("Scimitars up close, shortbows from cover.", [scimitar, shortbow])), []);
  // A word of a name is not the name.
  assert.deepEqual(names(kitNamed("They swing great clubs and fear the cross.", [scimitar])), ["Club"]);
  assert.deepEqual(names(kitNamed("Greatclubs and light crossbows.", [scimitar])), ["Greatclub", "Light Crossbow"]);
  assert.deepEqual(names(kitNamed("", [scimitar])), []);
  assert.deepEqual(names(kitNamed("Shoots from cover and runs when cornered.", [scimitar])), []);
  // No word but the names is read, so the language around them does not matter.
  assert.deepEqual(names(kitNamed("Sie tragen Spear und Mace, nie mehr.", [scimitar])), ["Spear", "Mace"]);
});

test("a weapon's name used for what a creature does arms nobody", () => {
  for (const text of [
    "They dart from cover to cover, and maul the weakest.",
    "Darts in, stabs, and darts out again.",
    "Whips its allies into a frenzy.",
    "Flails wildly when hurt.",
    "It spears whoever stands alone.",
    "Rushes in to club the leader first.",
    "They will sling anything they can lift, then dart away.",
  ]) {
    assert.deepEqual(names(kitNamed(text, [scimitar, shortbow])), [], text);
  }
  // The same words as things, however the list is written.
  for (const [text, wanted] of [
    ["Clubs, spears, a few slings.", ["Club", "Spear", "Sling"]],
    ["Slings from the ridge, then clubs up close.", ["Sling", "Club"]],
    ["Throws darts from cover, keeps a whip for the hounds", ["Dart", "Whip"]],
    ["One flail, two mauls and a lance", ["Flail", "Maul", "Lance"]],
    ["Armed with darts; the chief has a spear in each hand.", ["Dart", "Spear"]],
    ["They dart from cover to cover with a dart in hand.", ["Dart"]],
    ["Club or spear", ["Club", "Spear"]],
  ]) {
    assert.deepEqual(names(kitNamed(text, [scimitar, shortbow])), wanted, text);
  }
});

test("a weapon takes the place of the block's weapon of its own kind, and of nothing else", () => {
  assert.equal(attackReplaced([scimitar, shortbow], weapon("Spear")), scimitar);
  assert.equal(attackReplaced([scimitar, shortbow], weapon("Sling")), shortbow);
  // A wolf is handed no spear; a creature with no bow is handed no sling.
  assert.equal(attackReplaced([bite], weapon("Spear")), null);
  assert.equal(attackReplaced([scimitar], weapon("Sling")), null);
  // A weapon that does more than its die is the creature's own.
  assert.equal(attackReplaced([{ ...scimitar, riders: [{ dice: "1d6", type: "poison" }] }], weapon("Spear")), null);
  assert.equal(attackReplaced([{ ...scimitar, onHit: { condition: "poisoned" } }], weapon("Spear")), null);
  assert.equal(attackReplaced([{ ...scimitar, magical: true }], weapon("Spear")), null);
  assert.equal(attackReplaced([{ ...scimitar, damage: "1d6+1d4+2" }], weapon("Spear")), null);
  assert.deepEqual(names(kitFor(block({ attacks: [bite], tactics: "Spears and slings." }))), []);
  assert.deepEqual(names(kitFor(block({ attacks: [scimitar], tactics: "Spears and slings." }))), ["Spear"]);
});

test("a versatile weapon a block prints both ways is a plain weapon, and is swapped like one", () => {
  // SRD 5.1, Hobgoblin and Guard: every longsword and spear of the books prints its two-handed blow.
  const longsword = parseAttack({ name: "Longsword", desc: "Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) slashing damage, or 6 (1d10 + 1) slashing damage if used with two hands." });
  const spear = parseAttack({ name: "Spear", desc: "Melee or Ranged Weapon Attack: +3 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d6 + 1) piercing damage, or 5 (1d8 + 1) piercing damage if used with two hands to make a melee attack." });
  assert.ok(longsword.onHit && spear.onHit);
  assert.equal(attackReplaced([longsword], weapon("Club")), longsword);
  assert.equal(attackReplaced([spear], weapon("Mace")), spear);
  assert.equal(withKitWeapon(block({ attacks: [longsword] }), weapon("Club")).attacks[0].damage, "1d4+1");
  // One that does more besides is still the creature's own.
  assert.equal(attackReplaced([{ ...longsword, onHit: { ...longsword.onHit, condition: "poisoned" } }], weapon("Club")), null);
});

test("a copy handed a weapon keeps its own bonus and modifier, its other attacks, and a routine that named the old one", () => {
  const goblin = block({ attacksPerTurn: 2, routines: [[{ attack: "Scimitar", count: 2 }], [{ attack: "Shortbow", count: 2 }]], tactics: "Spears." });
  const armed = withKitWeapon(goblin, weapon("Spear"));
  assert.deepEqual(armed.attacks[0], { name: "Spear", toHit: 4, damage: "1d6+2", type: "piercing", mode: "both", reach: 5, range: { normal: 20, long: 60 } });
  assert.equal(armed.attacks[1], shortbow);
  assert.deepEqual(armed.routines, [[{ attack: "Spear", count: 2 }], [{ attack: "Shortbow", count: 2 }]]);
  assert.deepEqual(armed.kit, { weapon: "Spear" });
  assert.equal(armed.maxHp, 7);
  // A bigger die is a bigger die; the modifier is the creature's.
  assert.equal(withKitWeapon(goblin, weapon("Greatsword"), true).attacks[0].damage, "2d6+2");
  assert.deepEqual(withKitWeapon(goblin, weapon("Greatsword"), true).kit, { weapon: "Greatsword", prize: true });
  assert.equal(withKitWeapon(goblin, weapon("Glaive")).attacks[0].reach, 10);
  // A creature it cannot be handed to is left exactly as it was.
  const wolf = block({ attacks: [bite] });
  assert.equal(withKitWeapon(wolf, weapon("Spear")), wolf);
});

test("a Multiattack and a legendary action that name the old weapon name the new one", () => {
  const captain = block({
    traits: ["Multiattack: The captain makes two scimitar attacks and one Shortbow attack.", "Parry: It adds 2 to its AC."],
    fullLegendary: ["Cut. The captain makes one scimitar attack."],
    attacksPerTurn: 2,
  });
  const armed = withKitWeapon(captain, weapon("Light Hammer"));
  assert.deepEqual(armed.traits, ["Multiattack: The captain makes two light hammer attacks and one Shortbow attack.", "Parry: It adds 2 to its AC."]);
  assert.deepEqual(armed.fullLegendary, ["Cut. The captain makes one light hammer attack."]);
  assert.deepEqual(withKitWeapon(block({ traits: ["Scimitars: It carries two."] }), weapon("Mace")).traits, ["Maces: It carries two."]);
  // The lines go with the weapon when the prize changes hands.
  const holder = withKitWeapon(captain, weapon("Longsword"), true);
  const handed = prizeHandedOver(armed, holder);
  assert.match(handed.leader.traits[0], /two longsword attacks/);
  assert.match(handed.holder.traits[0], /two light hammer attacks/);
});

test("a big creature's weapon keeps a big creature's dice, and a brute its extra die", () => {
  const damageOf = (attack, name, traits = []) => withKitWeapon(block({ attacks: [attack], traits }), weapon(name)).attacks[0].damage.replace(/\s+/g, "");
  // SRD 5.1: an ogre's greatclub is 2d8 + 4 and a hill giant's 3d8 + 5, of a 1d8 weapon.
  const ogre = { ...scimitar, name: "Greatclub", toHit: 6, damage: "2d8+4", type: "bludgeoning" };
  assert.equal(damageOf(ogre, "Greataxe"), "2d12+4");
  assert.equal(damageOf(ogre, "Greatsword"), "4d6+4");
  assert.equal(damageOf({ ...ogre, damage: "3d8+5" }, "Club"), "3d4+5");
  // "A melee weapon deals one extra die of its damage": one more, not twice as many.
  const brute = ["Brute: A melee weapon deals one extra die of its damage when the bugbear hits with it (included in the attack)."];
  const bugbear = { ...scimitar, name: "Morningstar", damage: "2d8+2", type: "piercing" };
  assert.equal(damageOf(bugbear, "Longsword", brute), "2d8+2");
  assert.equal(damageOf(bugbear, "Maul", brute), "3d6+2");
  // The table's own dice, and dice that are the author's own, give the table's.
  assert.equal(damageOf(scimitar, "Greataxe"), "1d12+2");
  assert.equal(damageOf({ ...scimitar, damage: "2d10+2" }, "Spear"), "1d6+2");
});

test("the prize is the one weapon better than the rest, and there is none among equals", () => {
  assert.equal(prizeOf([weapon("Club"), weapon("Spear"), weapon("Longsword")]).name, "Longsword");
  assert.equal(prizeOf([weapon("Spear"), weapon("Mace")]), null);
  assert.equal(prizeOf([weapon("Longsword"), weapon("Battleaxe"), weapon("Club")]), null);
  assert.equal(prizeOf([weapon("Longsword")]), null);
  assert.equal(prizeOf([]), null);
});

// A lot that answers from a list, then 0: the draws a test wants, in order.
const lots = (...answers) => {
  const asked = [];
  const lot = (sides) => {
    asked.push(sides);
    return Math.min(sides - 1, answers.shift() ?? 0);
  };
  return { lot, asked };
};
const copies = (stats, count, more = {}) => Array.from({ length: count }, () => ({ stats, group: "custom:raider", fresh: true, ...more }));
const drawnNames = (drawn) => drawn.map((entry) => (entry ? `${entry.weapon.name}${entry.prize ? "!" : ""}` : null));

test("each copy draws from its kind's kit; one holds the prize, and it is the leader when the kind has one", () => {
  const raider = block({ attacks: [scimitar], tactics: "Clubs, spears, and one longsword." });
  // No leader: the lot names the holder (the third), and the others draw from the rest.
  const byLot = lots(2, 0, 1, 1);
  assert.deepEqual(drawnNames(drawKit(copies(raider, 4), null, byLot.lot)), ["Club", "Spear", "Longsword!", "Spear"]);
  assert.deepEqual(byLot.asked, [4, 2, 2, 2]);
  // A leader of the kind holds it, and no lot is thrown for who does.
  const led = lots(1, 0, 1);
  assert.deepEqual(drawnNames(drawKit(copies(raider, 4), 3, led.lot)), ["Spear", "Club", "Spear", "Longsword!"]);
  assert.deepEqual(led.asked, [2, 2, 2]);
  // Exactly one prize, whatever the lots say.
  for (let seed = 0; seed < 40; seed += 1) {
    let state = seed;
    const drawn = drawKit(copies(raider, 6), null, (sides) => (state = (state * 31 + 7) % 101) % sides);
    assert.equal(drawn.filter((entry) => entry?.prize).length, 1, `seed ${seed}`);
    assert.ok(drawn.every((entry) => entry && (entry.prize ? entry.weapon.name === "Longsword" : entry.weapon.name !== "Longsword")), `seed ${seed}`);
  }
});

test("who draws nothing: a block that names no weapon, a creature back from a fight, another kind's leader", () => {
  const plain = block();
  const none = lots();
  assert.deepEqual(drawKit(copies(plain, 3), null, none.lot), [null, null, null]);
  // A creature from the books throws no lot at all, so the dice are where they were.
  assert.deepEqual(none.asked, []);
  const raider = block({ attacks: [scimitar], tactics: "Clubs, spears, and one longsword." });
  const mixed = [...copies(raider, 2), ...copies(raider, 1, { fresh: false }), ...copies(plain, 1, { group: "srd:hobgoblin" })];
  // The leader (index 3) is another kind: it leads in its own arms, and the raiders' prize goes by lot.
  assert.deepEqual(drawnNames(drawKit(mixed, 3, lots(1, 0).lot)), ["Club", "Longsword!", null, null]);
  // One creature alone takes the first weapon its author named, and no lot.
  const alone = lots();
  assert.deepEqual(drawnNames(drawKit(copies(raider, 1), null, alone.lot)), ["Club"]);
  assert.deepEqual(alone.asked, []);
  // Two weapons of the same worth: no prize, everyone draws from both.
  const even = block({ attacks: [scimitar], tactics: "Spears and maces." });
  assert.deepEqual(drawnNames(drawKit(copies(even, 3), 0, lots(1, 0, 1).lot)), ["Mace", "Spear", "Mace"]);
});

test("a prepared fight's named leader takes the prize from whoever the lot gave it to", () => {
  const raider = block({ attacks: [scimitar, shortbow], routines: [[{ attack: "Scimitar", count: 2 }]], tactics: "Clubs and one longsword." });
  const holder = { ...withKitWeapon(raider, weapon("Longsword"), true), maxHp: 5 };
  const leader = { ...withKitWeapon(raider, weapon("Club")), maxHp: 9 };
  const handed = prizeHandedOver(leader, holder);
  assert.deepEqual(handed.leader.kit, { weapon: "Longsword", prize: true });
  assert.deepEqual(handed.holder.kit, { weapon: "Club" });
  assert.deepEqual(names(handed.leader.attacks), ["Longsword", "Shortbow"]);
  assert.deepEqual(names(handed.holder.attacks), ["Club", "Shortbow"]);
  assert.deepEqual(handed.leader.routines, [[{ attack: "Longsword", count: 2 }]]);
  assert.deepEqual(handed.holder.routines, [[{ attack: "Club", count: 2 }]]);
  // Only the weapon moves: each keeps the hit points it rolled.
  assert.equal(handed.leader.maxHp, 9);
  assert.equal(handed.holder.maxHp, 5);
  // Nothing to hand over: the leader holds it, or leads in arms of its own.
  assert.equal(prizeHandedOver(holder, leader), null);
  assert.equal(prizeHandedOver(block(), holder), null);
  assert.equal(prizeHandedOver(leader, leader), null);
});

test("the weapon shows in the copy's name, and the name still reads back to its kind and number", () => {
  assert.equal(kitName("Goblin 3", weapon("Spear")), "Goblin 3, spear");
  assert.equal(kitName("Goblin", weapon("Light Crossbow")), "Goblin, light crossbow");
  assert.deepEqual(unnumbered("Goblin 3, spear"), { base: "Goblin", number: 3, kit: "spear" });
  assert.deepEqual(unnumbered("Goblin, light crossbow"), { base: "Goblin", number: null, kit: "light crossbow" });
  assert.deepEqual(unnumbered("Goblin 3"), { base: "Goblin", number: 3 });
  // Every weapon of the table, as kitName writes it.
  for (const entry of KIT_WEAPONS) {
    assert.deepEqual(unnumbered(kitName("Ash Hound 12", entry)), { base: "Ash Hound", number: 12, kit: entry.name.toLowerCase() }, entry.name);
  }
  // A comma that is part of a name is the name's: only a weapon is read off the end.
  assert.deepEqual(unnumbered("Aldric, Duke of Ashford"), { base: "Aldric, Duke of Ashford", number: null });
  assert.deepEqual(unnumbered("Vex, the Bold 2"), { base: "Vex, the Bold", number: 2 });
  // What #1674's line says of a kind is said under the kind, once, whatever its copies hold.
  const tactics = "Shoots from cover.";
  const line = tacticsLine([
    { displayName: "Ash Hound 1, spear", stats: { tactics } },
    { displayName: "Ash Hound 2, club", stats: { tactics } },
  ]);
  assert.equal(line.split("Ash Hound").length - 1, 1, line);
  assert.ok(line.includes("Ash Hound: Shoots from cover."), line);
});

test("a copy is found by the name it shows and by that name without its weapon, and by nobody else's", () => {
  const key = (text) => textKey(text);
  assert.ok(copyNamed("Goblin 3, spear", key("goblin 3, spear")));
  assert.ok(copyNamed("Goblin 3, spear", key("Goblin 3")));
  assert.ok(copyNamed("Goblin, spear", key("goblin")));
  assert.ok(!copyNamed("Goblin 3, spear", key("Goblin")));
  assert.ok(!copyNamed("Goblin 3, spear", key("Goblin 2")));
  assert.ok(!copyNamed("Goblin 3, spear", key("spear")));
  assert.ok(!copyNamed("Goblin 3, spear", key("Goblin 3, club")));
  assert.ok(copyNamed("Goblin 3", key("goblin 3")));
  assert.ok(!copyNamed("Aldric, Duke of Ashford", key("Aldric")));
});

test("later arrivals are numbered in one run with copies that show a weapon, which keep it", () => {
  // Goblin 1 and 2 are taken, weapons and all; a lone armed copy takes a number and keeps its spear.
  assert.deepEqual(nameArrivals(["Goblin 1, spear", "Goblin 2, club"], ["Goblin", "Goblin"]), { names: ["Goblin 3", "Goblin 4"], renames: [] });
  assert.deepEqual(nameArrivals(["Goblin, spear"], ["Goblin"]), { names: ["Goblin 2"], renames: [{ index: 0, name: "Goblin 1, spear" }] });
});

test("a copy that shows its weapon is one of its kind wherever a kind is read off a name", () => {
  // The players' tracker folds a mob into one line, whatever its copies hold.
  const seat = (name) => seatIdentity({ id: name, slug: "custom", name, cr: 0.25, type: "humanoid" }, "fantasy").groupKey;
  assert.equal(seat("Ash Raider 1, spear"), "name:ash raider");
  assert.equal(seat("Ash Raider 2, club"), seat("Ash Raider 1, spear"));
  assert.notEqual(seat("Aldric, Duke of Ashford"), seat("Aldric"));
  // The cinematic ribbon's short label keeps the number, as "Husk 2" does.
  assert.equal(ribbonName("Ash Raider 3, spear"), "Raider 3");
  assert.equal(ribbonName("Salt-Glass Husk 2"), "Husk 2");
  assert.equal(ribbonName("Thane Ordwin"), "Thane");
  assert.equal(ribbonName("Old Rat"), "Old Rat");
  // The plate its name draws is its kind's.
  assert.equal(monsterPlaceholder("humanoid", { name: "Goblin 3, spear" }), monsterPlaceholder("humanoid", { name: "Goblin 3" }));
  // The chapter's record counts them together.
  assert.equal(foeList(["Ash Raider 1, spear", "Ash Raider 2, club", "Dire Wolf"]), "Ash Raider (2), Dire Wolf");
  // An award for a fight already paid, and a step of the story, name the kind.
  assert.equal(foeNamedIn("The ash raiders at the ford are beaten", ["Ash Raider 1, spear"]), "Ash Raider");
  assert.equal(lexicalMatch("Drive the ash raiders from the ford", "Ash Raider 3, light crossbow", "english"), true);
  assert.equal(hitDiseaseCondition("Ash Raider 3, spear"), hitDiseaseCondition("Ash Raider 3"));
});

test("a copy back in a fight keeps its weapon, and is told apart by its number alone", () => {
  assert.equal(freeName("Raider 2, spear", ["Raider 1, club"]), "Raider 2, spear");
  assert.equal(freeName("Raider 2, spear", ["Raider 1, club", "Raider 2, club"]), "Raider 3, spear");
  assert.equal(freeName("Goblin 2", ["Goblin 1", "Goblin 2"]), "Goblin 3");
  // Asked for by the name without the weapon, the survivor comes back and no fresh one is armed.
  const survivor = { displayName: "Ash Raider 2, spear", monsterName: "Ash Raider" };
  assert.equal(namesSurvivor({ monster: "Ash Raider", name: "Ash Raider 2" }, survivor, textKey), true);
  assert.equal(namesSurvivor({ monster: "Ash Raider" }, survivor, textKey), false);
  assert.equal(namesSurvivor({ monster: "Ash Raider" }, { displayName: "Ash Raider, spear", monsterName: "Ash Raider" }, textKey), false);
});

console.log(`kit-logic: ${passed} tests passed`);
