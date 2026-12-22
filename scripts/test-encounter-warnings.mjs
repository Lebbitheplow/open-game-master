// Plain-language encounter warnings (src/lib/workshop/encounter-warnings-logic.ts):
// the causes of a fight's danger worked out from OGM's own numbers, each
// pinned to the creature or the party member it is about.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { encounterWarnings, worstTurn, farAbove, CROWD_RATIO } = await import("../src/lib/workshop/encounter-warnings-logic.ts");
const { synthesizeStats } = await import("../src/lib/bestiary/synthesize.ts");

let passed = 0;
function test(name, run) {
  run();
  passed += 1;
  console.log(`  ok  ${name}`);
}

const foe = (name, stats, count = 1, ref = name.toLowerCase()) => ({ ref, name, count, stats });
const hero = (name, level, maxHp, extra = {}) => ({ id: name.toLowerCase(), name, level, maxHp, ally: false, ...extra });
const party = (level, hp) => ["Ada", "Bram", "Cael", "Dree"].map((name) => hero(name, level, hp));
const causes = (list) => list.map((entry) => entry.cause);

test("a creature whose one turn outdoes the frailest hero's hit points is named with that hero", () => {
  const ogre = { ...synthesizeStats(2), attacks: [{ name: "Greatclub", toHit: 6, damage: "2d8+4", type: "bludgeoning" }], attacksPerTurn: 1 };
  const list = encounterWarnings({ foes: [foe("Ogre", ogre)], heroes: [hero("Wren", 1, 8), hero("Tor", 1, 13)] });
  const drop = list.find((entry) => entry.cause === "one_turn_drop");
  assert.ok(drop, JSON.stringify(list));
  assert.equal(drop.severity, "danger");
  assert.match(drop.text, /Ogre can drop Wren \(level 1\) in one turn/);
  assert.deepEqual(drop.about.map((about) => [about.kind, about.name]), [["creature", "Ogre"], ["hero", "Wren"]]);
});

test("the party a workshop declares is spoken of as a typical character, and the chip says so", () => {
  const ogre = { ...synthesizeStats(2), attacks: [{ name: "Greatclub", toHit: 6, damage: "2d8+4", type: "bludgeoning" }] };
  const typical = { id: "party-0", name: "A level 1 character", level: 1, maxHp: 11, ally: false, typical: true };
  const [drop] = encounterWarnings({ foes: [foe("Ogre", ogre)], heroes: [typical] });
  assert.match(drop.text, /^Ogre can drop a typical level 1 character in one turn/);
  assert.equal(drop.about[1].typical, true);
});

test("twice the hero's hit points in one turn is a kill outright, by the SRD's instant death rule", () => {
  const giant = { ...synthesizeStats(7), attacks: [{ name: "Rock", toHit: 8, damage: "4d10+6", type: "bludgeoning" }], attacksPerTurn: 2 };
  const list = encounterWarnings({ foes: [foe("Hill Giant", giant)], heroes: [hero("Wren", 1, 8)] });
  assert.deepEqual(causes(list).filter((cause) => cause.startsWith("one_turn")), ["one_turn_kill"]);
  assert.match(list[0].text, /kill Wren outright/);
});

test("a goblin against level 5 heroes drops nobody, and nothing is said", () => {
  const goblin = { ...synthesizeStats(0.25), attacks: [{ name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing" }] };
  assert.deepEqual(encounterWarnings({ foes: [foe("Goblin", goblin, 4)], heroes: party(5, 40) }), []);
});

test("worst turn: the routine's swings with their riders, or a breath when it is bigger", () => {
  const stats = { ...synthesizeStats(5), attacks: [{ name: "Bite", toHit: 6, damage: "2d6+3", type: "piercing", onHit: { damage: "2d6", damageType: "poison" } }], attacksPerTurn: 2, specials: [] };
  assert.equal(worstTurn(stats).damage, Math.round((10 + 7) * 2));
  const breath = { ...stats, specials: [{ name: "Fire Breath", damage: "12d6", dc: 15, save: "dex", recharge: 5 }] };
  assert.deepEqual(worstTurn(breath), { damage: 42, what: "Fire Breath" });
});

test("a crowd: past two and a half creatures a character, the dice spike", () => {
  const rat = { ...synthesizeStats(0), attacks: [{ name: "Bite", toHit: 2, damage: "1d4", type: "piercing" }] };
  const crowd = encounterWarnings({ foes: [foe("Rat", rat, 10)], heroes: party(1, 10) });
  assert.ok(causes(crowd).includes("crowd"));
  assert.match(crowd.find((entry) => entry.cause === "crowd").text, /10 creatures against 4 in the party is 2\.5 for each/);
  assert.ok(!causes(encounterWarnings({ foes: [foe("Rat", rat, Math.floor(4 * CROWD_RATIO) - 1)], heroes: party(1, 10) })).includes("crowd"));
});

test("nobody gets past an immunity: every type the party deals is shrugged off, and everyone is named", () => {
  const ghost = { ...synthesizeStats(3), immune: "bludgeoning, piercing, and slashing from nonmagical attacks" };
  const deals = [{ type: "slashing", magical: false }];
  const list = encounterWarnings({ foes: [foe("Ghost", ghost)], heroes: [hero("Ada", 3, 28, { deals }), hero("Bram", 3, 25, { deals: [{ type: "piercing", magical: false }] })] });
  const wall = list.find((entry) => entry.cause === "no_way_past");
  assert.ok(wall, JSON.stringify(list));
  assert.deepEqual(wall.about.map((about) => about.name), ["Ghost", "Ada", "Bram"]);
  // A magic weapon, or a spell, gets through.
  const armed = encounterWarnings({ foes: [foe("Ghost", ghost)], heroes: [hero("Ada", 3, 28, { deals: [...deals, { type: "fire", magical: true }] })] });
  assert.ok(!causes(armed).includes("no_way_past"));
});

test("everything resisted is a caution, not a wall; a party known only by level says nothing about it", () => {
  const golem = { ...synthesizeStats(3), resist: "bludgeoning, piercing, and slashing from nonmagical attacks" };
  const list = encounterWarnings({ foes: [foe("Clay Golem", golem)], heroes: [hero("Ada", 3, 28, { deals: [{ type: "slashing", magical: false }] })] });
  assert.equal(list.find((entry) => entry.cause === "resists_all")?.severity, "caution");
  assert.ok(!causes(encounterWarnings({ foes: [foe("Clay Golem", golem)], heroes: party(3, 25) })).includes("resists_all"));
});

test("a creature far above the party: past their level at the low tiers, past half as much again above them", () => {
  assert.equal(farAbove(3, 2), true);
  assert.equal(farAbove(2, 2), false);
  assert.equal(farAbove(15, 12), false);
  assert.equal(farAbove(19, 12), true);
  const troll = synthesizeStats(5);
  const list = encounterWarnings({ foes: [foe("Troll", troll)], heroes: party(3, 60) });
  assert.match(list.find((entry) => entry.cause === "far_above").text, /Troll is challenge 5, far above a level 3 party/);
  // An ally's level is not the party's: a level 10 companion beside level 3
  // heroes does not make a CR 5 troll fair.
  const withAlly = encounterWarnings({ foes: [foe("Troll", troll)], heroes: [...party(3, 60), { ...hero("Sir Ulm", 10, 90), ally: true }] });
  assert.ok(causes(withAlly).includes("far_above"));
});

test("a lone creature with no legendary actions is out-acted; a boss with them is not", () => {
  const brute = synthesizeStats(4);
  assert.ok(causes(encounterWarnings({ foes: [foe("Brute", brute)], heroes: party(5, 60) })).includes("lone_foe"));
  const boss = { ...brute, traits: ["Legendary actions: The creature can take 2 legendary actions a round."] };
  assert.ok(!causes(encounterWarnings({ foes: [foe("Brute", boss)], heroes: party(5, 60) })).includes("lone_foe"));
  assert.ok(!causes(encounterWarnings({ foes: [foe("Brute", brute, 2)], heroes: party(5, 60) })).includes("lone_foe"));
});

test("fights the simulator could not finish point at the creatures that hold out", () => {
  const troll = { ...synthesizeStats(5), regeneration: { amount: 10 } };
  const imp = synthesizeStats(1);
  const list = encounterWarnings({ foes: [foe("Troll", troll), foe("Imp", imp)], heroes: party(8, 70), sim: { runs: 200, stalemates: 40 } });
  const stuck = list.find((entry) => entry.cause === "stalemate");
  assert.match(stuck.text, /20% of the fights never ended/);
  assert.deepEqual(stuck.about.map((about) => about.name), ["Troll"]);
  assert.ok(!causes(encounterWarnings({ foes: [foe("Troll", troll)], heroes: party(8, 70), sim: { runs: 200, stalemates: 10 } })).includes("stalemate"));
});

test("dangers come before cautions, and one line per creature however many rows name it", () => {
  const ogre = { ...synthesizeStats(2), attacks: [{ name: "Greatclub", toHit: 6, damage: "2d8+4", type: "bludgeoning" }] };
  const list = encounterWarnings({ foes: [foe("Ogre", ogre, 2), foe("Ogre", ogre, 3)], heroes: [hero("Wren", 1, 8)] });
  assert.equal(list.filter((entry) => entry.cause === "one_turn_drop").length, 1);
  const order = list.map((entry) => entry.severity);
  assert.deepEqual(order, [...order].sort((a, b) => (a === b ? 0 : a === "danger" ? -1 : 1)));
  assert.ok(causes(list).includes("crowd"), "five ogres against one hero is a crowd");
});

test("the words go through the caller's translator", () => {
  const ogre = { ...synthesizeStats(2), attacks: [{ name: "Greatclub", toHit: 6, damage: "2d8+4", type: "bludgeoning" }] };
  const seen = [];
  encounterWarnings({ foes: [foe("Ogre", ogre)], heroes: [hero("Wren", 1, 8)] }, (key, vars) => {
    seen.push(key);
    return key.replace(/\{(\w+)\}/g, (_, name) => String(vars?.[name] ?? ""));
  });
  assert.ok(seen.some((key) => key.startsWith("{creature} can drop {hero}")));
});

console.log(`encounter warnings: ${passed} tests passed.`);
