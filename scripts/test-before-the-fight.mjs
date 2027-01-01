// What a hero did just before a fight carries into it (encounter-open.ts
// carryHides, readyForTheFight).
//
// Arc run F41, F184: Pip hid behind the shelves (Stealth 17), the fight
// opened on the next turn, and his first shot was rolled as from plain sight:
// no advantage, no Sneak Attack. Only a Hide inside the fight laid `hidden`.
// F141: "ready to shoot the first thing that breaks the surface" was lost
// the moment initiative was rolled, and nothing was given for it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-before-the-fight");
const world = await openWorld();
const kit = await combatKit(world);
const { passivePerceptionFor } = await import("../src/lib/bestiary/statblock.ts");

const pip = world.addHero({
  name: "Pip", class: "rogue", level: 3, maxHp: 24, proficiencies: { ...TRAINED, skills: ["stealth"] },
  abilities: { str: 8, dex: 16, con: 12, int: 12, wis: 12, cha: 12 },
  equipment: [{ name: "Shortbow", qty: 1 }, { name: "Arrows", qty: 20 }],
});
const grusha = world.addHero({
  name: "Grusha", class: "barbarian", level: 3, maxHp: 35, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
  equipment: [{ name: "Greataxe", qty: 1 }],
});
const hidden = (hero) => world.sheet(hero.id).conditions.includes("hidden");

// A Stealth check out of a fight, with the d20 forced.
async function sneak(hero, face) {
  world.dice(face);
  const out = await world.invoke("request_roll", { characterId: hero.id, kind: "skill_check", skill: "stealth", reason: "hides behind the shelves" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  return out.result.total;
}

async function open(args = {}) {
  await world.beginFight([{ monster: "goblin" }], { heroFaces: { [pip.id]: 12, [grusha.id]: 12 }, enemyFace: 5, ...args });
  return world.encounter();
}

await test("a hide that beats the foes' passive Perception carries in as hidden, and the first shot has advantage", async () => {
  await kit.endFight();
  const total = await sneak(pip, 15);
  world.say("dm", "Pip is out of the light behind the shelves. Something drags itself along the gallery.");
  const before = world.sheet(pip.id).conditions.includes("hidden");
  assert.equal(before, false, "no fight, no hidden state yet");
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin" }], summary: "It comes through the door." });
  assert.equal(started.ok, true, started.error);
  const [goblin] = world.enemies();
  // A block that prints no passive Perception has the one its Wisdom gives
  // (the built-in goblin, with no content pack installed).
  assert.ok(total >= passivePerceptionFor(goblin.stats), `Stealth ${total}`);
  assert.equal(hidden(pip), true, JSON.stringify(started.result.startsHidden));
  assert.equal(hidden(grusha), false);
  assert.match(started.result.startsHidden, new RegExp(`Pip starts the fight hidden: their Stealth of ${total} from before it beats the foes' passive Perception`));
  await kit.endFight();
});

await test("a hide that did not beat it, or one from scenes ago, does not", async () => {
  await sneak(pip, 1);
  world.say("dm", "The lamp gutters.");
  const low = await world.invoke("start_encounter", { enemies: [{ monster: "goblin" }] });
  assert.equal(low.ok, true, low.error);
  assert.equal(hidden(pip), false);
  assert.equal(low.result.startsHidden, undefined);
  await kit.endFight();

  await sneak(pip, 18);
  for (const line of ["They walk on.", "The stair goes down.", "A door, banded in iron."]) {
    world.say("dm", line);
  }
  const stale = await world.invoke("start_encounter", { enemies: [{ monster: "goblin" }] });
  assert.equal(stale.ok, true, stale.error);
  assert.equal(hidden(pip), false, "a hide three narrations old still counted");
  await kit.endFight();
});

// Player report, 2026-12-31: a sneak won with a 17, then a shot from the
// grass, and the ambush rolled the sneak again and lost it.
await test("an ambush is decided by the Stealth the party crept up on, not by a second roll", async () => {
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const stealthRolls = () => listRecentRolls(world.campaignId, 80).filter((roll) => /stealth/i.test(roll.detail)).length;
  const pips = await sneak(pip, 15);
  const grushas = await sneak(grusha, 17);
  world.say("dm", "They lie in the heather. Nobody by the fire has looked up.");
  const before = stealthRolls();
  // Ones on every die: rolled again, neither sneak would hold.
  world.dice(1, 1, 1, 1, 1, 1, 1, 1);
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin" }], ambush: "party" });
  world.clearDice();
  assert.equal(started.ok, true, started.error);
  assert.equal(stealthRolls(), before, "a sneak was rolled twice");
  assert.ok(started.result.ambush.startsWith(`The party's Stealth: ${pips}, ${grushas} (Pip and Grusha's Stealth check from before the fight stands: it was not rolled again).`), started.result.ambush);
  assert.match(started.result.ambush, /caught unaware and surprised/);
  assert.equal(hidden(pip), true);
  assert.equal(hidden(grusha), true);
  await kit.endFight();
});

await test("one who never crept is rolled for, and a poor sneak stands as well", async () => {
  await sneak(pip, 1);
  world.say("dm", "A twig goes.");
  world.dice(20, 20, 20, 20, 20, 20);
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin" }], ambush: "party" });
  world.clearDice();
  assert.equal(started.ok, true, started.error);
  assert.match(started.result.ambush, /Pip's Stealth check from before the fight stands/);
  assert.match(started.result.ambush, /nobody is surprised/);
  await kit.endFight();
});

await test("a hero ready before the fight rolls initiative with advantage, and the roll says why", async () => {
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  world.clearDice();
  const before = new Set(listRecentRolls(world.campaignId, 40).map((roll) => roll.id));
  // The console's fight asks the table's initiative as it opens: the goblin's
  // die, then Pip's two (he keeps the higher), then Grusha's one.
  world.dice(5, 4, 17, 9);
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin" }], readied: [pip.id] });
  world.clearDice();
  assert.equal(started.ok, true, started.error);
  assert.match(started.result.readied, /Pip was ready before the fight began: initiative with advantage/);
  // Being ready has given all it gives once his own first turn starts, and at
  // 20 he goes first (encounter-open.ts: until that turn).
  assert.ok(!world.sheet(pip.id).conditions.includes("ready for the fight"));
  const rolls = listRecentRolls(world.campaignId, 40).filter((roll) => roll.kind === "initiative" && !before.has(roll.id));
  const pips = rolls.find((roll) => roll.characterId === pip.id);
  const grushas = rolls.find((roll) => roll.characterId === grusha.id);
  assert.match(pips.expression, /2d20kh1/, pips.expression);
  assert.equal(pips.total, 17 + 3);
  assert.doesNotMatch(grushas.expression, /2d20/, grushas.expression);
  await kit.endFight();
});

await test("Ready taken before a fight is how the AI GM says it: no refusal, and advantage when the fight opens within the minute", async () => {
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const readied = await world.invoke("take_action", { characterId: pip.id, action: "ready", trigger: "the first thing that breaks the surface" });
  assert.equal(readied.ok, true, readied.error);
  assert.match(readied.result.applied, /Pip is ready for: the first thing that breaks the surface\. No fight is on/);
  assert.ok(world.sheet(pip.id).conditions.includes("ready for the fight"));
  const before = new Set(listRecentRolls(world.campaignId, 40).map((roll) => roll.id));
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin" }] });
  assert.equal(started.ok, true, started.error);
  assert.match(started.result.readied, /Pip was ready before the fight began/);
  const pips = listRecentRolls(world.campaignId, 40).find((roll) => roll.kind === "initiative" && roll.characterId === pip.id && !before.has(roll.id));
  assert.match(pips.expression, /2d20kh1/, pips.expression);
  await kit.endFight();
});

await test("nobody the foes surprised was ready or hidden", async () => {
  await sneak(pip, 18);
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin" }], surprised: "party", readied: [pip.id, grusha.id] });
  assert.equal(started.ok, true, started.error);
  assert.equal(hidden(pip), false);
  assert.equal(started.result.readied, undefined);
  assert.ok(!world.sheet(pip.id).conditions.includes("ready for the fight"));
  await kit.endFight();
});

finish();
