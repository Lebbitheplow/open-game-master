// The traits a creature's block prints are the server's to judge
// (src/lib/dm/first-strike.ts). Arc run 2026-12-28, G179: the server had
// written "Ambusher" onto a boss and never read it, so the GM claimed its
// advantage by name against a hero who had just ended his turn, and was given
// it.
import assert from "node:assert/strict";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-trait-claims");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const ai = await aiEngine(world);
const { catchesSurprised, creatureClaim, firstStrikeTrait, noTurnYet } = await import("../src/lib/dm/first-strike.ts");
const { conditionSaveLean } = await import("../src/lib/dm/forced-save.ts");
const { hitTraitDice } = await import("../src/lib/dm/side-allies.ts");
const { manualTraits } = await import("../src/lib/dm/monster-traits.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { hasTrait } = await import("../src/lib/dm/monster-abilities.ts");

const OWN = "Ambusher: It has advantage on attack rolls against any creature that has not yet taken a turn in the fight.";
const DOPPELGANGER = "Ambusher: The doppelganger has advantage on attack rolls against any creature it has surprised.";
const ASSASSIN = "Assassinate: During its first turn, the assassin has advantage on attack rolls against any creature that hasn't taken a turn. Any hit the assassin scores against a surprised creature is a critical hit.";
const HUNTER = "Pack Hunter: It has advantage on an attack roll against a creature when one of its allies stands next to that creature.";
// The call as the run's GM sent it.
const REASON = "Ambusher: advantage against any creature that has not yet taken a turn in the fight";
const CLAIM = { advantage: "advantage", advantageSource: "other", advantageReason: REASON };

const hero = (name) => world.addHero({ user: world.addUser(name.toLowerCase()), name, class: "fighter", level: 5, maxHp: 200, abilities: { str: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1 }] });
const ode = hero("Ode");
const isk = hero("Isk");

// A dummy with these traits beside the hero whose turn it is, its own turn due.
async function face(traits, { round = 1, up = ode } = {}) {
  await kit.endFight();
  await kit.fight(2);
  kit.openField();
  const [foe, other] = world.enemies();
  kit.setEnemy(foe.id, { stats: { traits, fullTraits: traits } });
  kit.giveTurn(up.id);
  kit.scatter();
  kit.place(ode.id, 5, 5);
  kit.place(isk.id, 5, 7);
  kit.place(foe.id, 6, 5);
  const fight = world.encounter();
  kit.saveEncounter({ ...fight, round, legendary: { ...fight.legendary, due: [foe.id], acted: undefined } });
  ai.fresh();
  return { foe, other };
}
const situation = (result) => [...(result.result?.conditionEffects ?? []), result.result?.advantageNote ?? ""].join(" | ");
const swings = () => listRecentRolls(world.campaignId, 20).filter((roll) => roll.kind === "attack");

await test("The block's own words decide what a trait asks for", () => {
  assert.deepEqual(firstStrikeTrait({ traits: [OWN] }), { name: "Ambusher", against: "unacted", crit: false });
  assert.deepEqual(firstStrikeTrait({ traits: [DOPPELGANGER] }), { name: "Ambusher", against: "surprised", crit: false });
  assert.deepEqual(firstStrikeTrait({ traits: [ASSASSIN] }), { name: "Assassinate", against: "unacted", crit: true });
  assert.equal(firstStrikeTrait({ traits: ["Ambusher"] })?.against, "unacted", "a name with no rule under it");
  for (const other of ["Ambusher: It has advantage on Dexterity (Stealth) checks made in water.", "Alert: It can't be surprised.", "Surprise Attack: If the bugbear surprises a creature and hits it with an attack during the first round of combat, the target takes an extra 7 (2d6) damage from the attack.", "Read Thoughts: Until the end of its turn, it has advantage on attack rolls against the creature."]) {
    assert.equal(firstStrikeTrait({ traits: [other] }), null, other);
  }
  assert.deepEqual(manualTraits({ traits: [OWN, HUNTER, "Rampage: It bites again."] }), ["Rampage"], "what the server judges is not the GM's to apply");
  assert.deepEqual(manualTraits({ traits: ["Ambusher: It has advantage on Dexterity (Stealth) checks made in water."] }), ["Ambusher"], "what it does not judge stays theirs");
});

await test("Who has had a turn is read from the fight's own record", () => {
  const order = [{ kind: "pc", characterId: "a" }, { kind: "enemy", enemyId: "x" }, { kind: "pc", characterId: "b" }, { kind: "enemy", enemyId: "y" }];
  const fight = (more = {}, legendary = {}) => ({ orderReady: true, order, round: 1, turnIndex: 2, surprisedIds: [], turnBudget: null, legendary, ...more });
  assert.equal(noTurnYet(fight(), "x", "a"), false);
  assert.equal(noTurnYet(fight(), "x", "b"), true, "up next, nothing done");
  assert.equal(noTurnYet(fight({ turnBudget: { ownerId: "b", actionUsed: true, bonusUsed: false, attacksMade: 1 } }), "x", "b"), false, "in the middle of their first turn");
  assert.equal(noTurnYet(fight({}, { due: ["x"] }), "y", "x"), true, "passed, and still to play");
  assert.equal(noTurnYet(fight({}, { due: ["x"], acted: { round: 1, ids: ["x"] } }), "y", "x"), false);
  assert.equal(noTurnYet(fight({ turnIndex: 0 }, { rest: { wrap: true } }), "y", "b"), false, "the round is at its end");
  assert.equal(noTurnYet(fight({ round: 11 }), "x", "b"), false);
  // Surprise, and the round a whole party loses to it, played in round 2.
  assert.equal(catchesSurprised(fight({ surprisedIds: ["a"] }), "x", "a"), true);
  const lost = fight({ round: 2, turnIndex: 0 }, { ambushed: ["a", "b"] });
  assert.equal(catchesSurprised(lost, "x", "a"), true);
  assert.equal(noTurnYet(lost, "x", "b"), true);
  assert.equal(catchesSurprised({ ...lost, legendary: { ambushed: ["a"], acted: { round: 2, ids: ["x"] } } }, "x", "a"), false, "its own turn of round 2");
});

await test("The GM names Ambusher against a hero who has had their turn, and the server sets it aside and says why", async () => {
  // The first of the two in the order has ended their turn; the second is up.
  const heroes = () => world.encounter().order.filter((entry) => entry.kind === "pc").map((entry) => entry.characterId);
  await face([OWN]);
  const [done, up] = heroes().map((id) => (id === ode.id ? ode : isk));
  for (const round of [1, 11]) {
    const { foe } = await face([OWN], { round, up });
    assert.deepEqual(heroes(), [done.id, up.id]);
    kit.place(done.id, 5, 5);
    kit.place(up.id, 5, 7);
    const before = new Set(swings().map((roll) => roll.id));
    const struck = await ai.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: done.id, ...CLAIM });
    assert.equal(struck.ok, true, JSON.stringify(struck));
    assert.match(situation(struck), new RegExp(`advantage claimed from Ambusher was set aside: ${done.name} has already taken a turn in this fight`), `round ${round}`);
    const thrown = swings().filter((roll) => !before.has(roll.id));
    assert.ok(thrown.length && thrown.every((roll) => roll.advantage !== "advantage"), JSON.stringify(thrown.map((roll) => roll.advantage)));
  }
});

await test("Before the hero's first turn: the server gives it by itself, claimed or not", async () => {
  for (const claim of [{}, CLAIM]) {
    const { foe } = await face([OWN]);
    const before = new Set(swings().map((roll) => roll.id));
    const struck = await ai.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id, ...claim });
    assert.equal(struck.ok, true, JSON.stringify(struck));
    assert.match(situation(struck), /Ambusher: Ode has not taken a turn yet, advantage/);
    assert.doesNotMatch(situation(struck), /set aside|GM ruling/);
    assert.deepEqual(swings().filter((roll) => !before.has(roll.id)).map((roll) => roll.advantage), ["advantage"]);
  }
});

await test("A trait the block does not have gives nothing, and neither does any other reason of the GM's own", () => {
  const base = { requested: "advantage", source: "other", byAi: true, attacker: { displayName: "Reed Stalker", stats: { traits: [] } }, targetName: "Ode", first: false, pack: false };
  assert.match(creatureClaim({ ...base, reason: REASON }).note, /Reed Stalker's stat block has no such trait/);
  assert.match(creatureClaim({ ...base, reason: "Pack Tactics", attacker: { displayName: "Wolf", stats: { traits: ["Pack Tactics: The wolf has advantage."] } } }).note, /no ally of Wolf, up and able, is within 5 feet of Ode/);
  // The run's own rulings, and one that only sounds like a trait: nothing the
  // server can check (arc run 2027-01-01).
  for (const reason of ["Six sentries stand to the tower with their backs to the camp, and thick fog cuts visibility to a few paces", "Soldier 3 is bleeding out and cannot set his feet against the spear", "The pack drops on them from the ambush in the reeds"]) {
    assert.equal(creatureClaim({ ...base, reason }).requested, "none", reason);
  }
  assert.equal(creatureClaim({ ...base, reason: REASON, byAi: false }).requested, "advantage", "a person running the table rules as they like");
  assert.equal(creatureClaim({ ...base, requested: "disadvantage", reason: REASON }).requested, "disadvantage");
});

await test("Pack Hunter, the name the workshop's drafts use, is played as the rule under it", async () => {
  assert.equal(hasTrait({ traits: [HUNTER] }, "packTactics"), true);
  assert.equal(hasTrait({ traits: ["Pack Hunter: It has advantage on checks to track prey."] }, "packTactics"), false);
  const { foe, other } = await face([HUNTER], { round: 3 });
  kit.place(other.id, 4, 5);
  const struck = await ai.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id });
  assert.equal(struck.ok, true, JSON.stringify(struck));
  assert.match(situation(struck), /Pack Tactics: advantage/);
});

await test("An assassin's hit on a surprised hero is a critical hit, in the round a whole party lost as well", async () => {
  const { foe } = await face([ASSASSIN], { round: 2 });
  const fight = world.encounter();
  kit.saveEncounter({ ...fight, legendary: { ...fight.legendary, ambushed: [ode.id, isk.id], acted: { round: 2, ids: [], owed: [foe.id] } } });
  world.dice([14, 14, 3, 3]);
  const struck = await ai.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id });
  world.clearDice();
  assert.equal(struck.ok, true, JSON.stringify(struck));
  assert.match(situation(struck), /Assassinate: Ode is surprised, advantage, and a hit is a critical hit/);
  assert.match(JSON.stringify(struck.result), /"crit":true/);
});

await test("Surprise Attack's dice count when the whole party was surprised", async () => {
  const bugbear = { id: "x", stats: { traits: ["Surprise Attack: If the bugbear surprises a creature and hits it with an attack during the first round of combat, the target takes an extra 7 (2d6) damage from the attack."] } };
  const fight = { ...world.encounter(), round: 2, surprisedIds: [], legendary: { ambushed: [ode.id] } };
  assert.deepEqual(hitTraitDice(fight, bugbear, ode.id, {}, true).dice, ["2d6"]);
  assert.deepEqual(hitTraitDice({ ...fight, round: 3, legendary: {} }, bugbear, ode.id, {}, true).dice, []);
});

await test("Brave, Fey Ancestry and the drafts' Stubborn lend their advantage to the save they name, and to no other", () => {
  const lean = (trait, against) => conditionSaveLean({ traits: [trait] }, against);
  assert.deepEqual(lean("Brave: The knight has advantage on saving throws against being frightened.", "frightened"), ["advantage"]);
  assert.deepEqual(lean("Stubborn: It has advantage on saving throws against being frightened.", "frightened"), ["advantage"]);
  assert.deepEqual(lean("Dark Devotion: The fanatic has advantage on saving throws against being charmed or frightened.", ["charmed"]), ["advantage"]);
  assert.deepEqual(lean("Brave: The knight has advantage on saving throws against being frightened.", "stunned"), []);
  assert.deepEqual(lean("Magic Resistance: It has advantage on saving throws against spells and other magical effects.", "frightened"), []);
  assert.deepEqual(lean("Heart of the Pack: While an ally is near, it has advantage on saving throws against being frightened.", "frightened"), [], "a condition on it is the GM's to read");
});

await finish();
