// A grapple and the restraint it brings end together (grapple-logic.ts).
//
// SRD 5.1, Monsters: a crocodile's, a giant frog's or a giant toad's bite
// grapples, and "until this grapple ends, the target is restrained". A
// grapple "ends if the grappler is incapacitated". At a live table a hero
// bitten by a crocodile, a frog and a jackal stayed restrained after each
// creature died: the kill ended the grapple alone, the AI was refused when it
// tried to lift the restraint (it named a creature, so the engine kept it),
// an escape found no grapple to break, and the end of the fight left it too.
//
// The creatures are the bundled SRD blocks, so the suite needs no content
// pack. Dice forced; every check reads a stored row.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { readPage, rowOfBlock } from "./lib/srd-bestiary.mjs";

const { test, finish } = suite("test-grapple-restraint");

const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { gateAiCall } = await import("../src/lib/dm/ai-gate.ts");
const { patchEnemyConditions } = await import("../src/lib/db/encounters.ts");
const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
const { strandedSources, withoutGrapples } = await import("../src/lib/dm/grapple-logic.ts");

const book = JSON.parse(fs.readFileSync(new URL("../src/lib/rulebook/srd-5.1.json", import.meta.url), "utf8"));
function srd(title) {
  const page = book.pages.find((entry) => entry.title === title && entry.kind === "monster");
  const parsed = parseMonster(rowOfBlock(title, readPage(page.md)));
  return parsed.stats ?? parsed;
}

const world = await openWorld();
const kit = await combatKit(world);
const kara = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 150, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});

// The AI GM's call, through the gate every model call passes (ai-gate.ts)
// and then the engine, as one call of its turn.
function aiCall(name, args) {
  const turn = createDmTurn(world.campaignId, []);
  const gated = gateAiCall(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheetsById: new Map([[kara.id, world.sheet(kara.id)]]) });
  if ("result" in gated) {
    return { ok: false, error: gated.result.error };
  }
  return invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args: JSON.parse(gated.args) });
}

const holds = (id, name) => world.sheet(id).conditions.some((entry) => entry.toLowerCase() === name);
const restrainedBy = (id) => {
  const entry = world.sheet(id).conditionMeta?.restrained;
  return holds(id, "restrained") && entry ? [entry, ...(entry.others ?? [])].map((instance) => instance.source) : [];
};

// Kara on the board beside `count` creatures, each the SRD block `title`.
async function facing(title, count = 1) {
  await kit.endFight();
  await kit.fight(count, { heroFaces: { [kara.id]: 20 } });
  const stats = srd(title);
  const foes = world.enemies();
  foes.forEach((foe, index) => {
    kit.setEnemy(foe.id, { ac: stats.ac, maxHp: stats.maxHp, currentHp: stats.maxHp, stats });
    kit.place(foe.id, 4, 4 + index * 2);
  });
  kit.place(kara.id, 5, 5);
  return world.enemies();
}

// The creature's bite, forced to hit.
async function bite(foe, attack = "Bite") {
  kit.freshRound();
  world.dice(19, 5, 5, 5, 5, 5);
  const out = await world.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: kara.id, attack });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  return out;
}

for (const title of ["Crocodile", "Giant Frog"]) {
  await test(`A ${title.toLowerCase()} killed lets go: its grapple and the restraint it brought both end`, async () => {
    const [foe] = await facing(title);
    await bite(foe);
    assert.deepEqual(restrainedBy(kara.id), [foe.id], "the bite did not restrain");
    const slain = await world.invoke("damage_enemy", { enemyId: foe.id, amount: 200 });
    assert.equal(slain.ok, true, slain.error);
    assert.equal(holds(kara.id, "grappled"), false, "still grappled by a dead creature");
    assert.equal(holds(kara.id, "restrained"), false, `still restrained by a dead ${title.toLowerCase()}: ${JSON.stringify(world.sheet(kara.id).conditionMeta)}`);
    assert.match(slain.result.released ?? "", /grappled, restrained/);
  });
}

await test("Two crocodiles: the one killed takes its own restraint; the living one still restrains her", async () => {
  const [first, second] = await facing("Crocodile", 2);
  await bite(first);
  await bite(second);
  assert.deepEqual(restrainedBy(kara.id).sort(), [first.id, second.id].sort());
  const slain = await world.invoke("damage_enemy", { enemyId: first.id, amount: 200 });
  assert.equal(slain.ok, true, slain.error);
  assert.deepEqual(restrainedBy(kara.id), [second.id], "the living crocodile's restraint went too, or the dead one's stayed");
  assert.ok(holds(kara.id, "grappled"));
});

await test("The GM lifting a crocodile's grapple by hand lifts its restraint with it", async () => {
  const [foe] = await facing("Crocodile");
  await bite(foe);
  const out = await world.invoke("clear_condition", { characterId: kara.id, condition: "grappled", reason: "the GM rules the jaws open" });
  assert.equal(out.ok, true, out.error);
  assert.equal(holds(kara.id, "restrained"), false, "the restraint outlived the grapple it rode on");
  assert.match(out.result.cleared, /grappled, restrained/);
});

await test("A creature's grapple lifted by hand lifts the restraint the same grappler holds on it", async () => {
  const [foe] = await facing("Crocodile");
  patchEnemyConditions(foe.id, ["grappled", "restrained"], { grappled: { source: kara.id }, restrained: { source: kara.id } });
  const out = await world.invoke("clear_condition", { enemyId: foe.id, condition: "grappled", reason: "she lets go" });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(kit.enemy(foe.id).conditions, []);
});

// A save from before the fix: the crocodile is dead and its restraint stayed.
// A second crocodile keeps the fight going.
async function stranded() {
  const [foe] = await facing("Crocodile", 2);
  await world.invoke("damage_enemy", { enemyId: foe.id, amount: 200 });
  world.patch(kara.id, { conditions: ["restrained"], conditionMeta: { restrained: { source: foe.id } } });
  return foe;
}

await test("The AI may lift a restraint its crocodile left behind, where it was refused as held by the engine", async () => {
  await stranded();
  const out = await aiCall("clear_condition", { characterId: kara.id, condition: "restrained", reason: "the crocodile is dead" });
  assert.equal(out.ok, true, out.error);
  assert.equal(holds(kara.id, "restrained"), false);
});

await test("An escape frees her of a restraint nothing holds any more, with no check and no action", async () => {
  await stranded();
  kit.giveTurn(kara.id);
  const out = await world.invoke("take_action", { characterId: kara.id, action: "escape" });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.success, true, JSON.stringify(out.result));
  assert.match(out.result.note, /no action was spent/);
  assert.equal(holds(kara.id, "restrained"), false);
});

await test("The end of the fight ends a restraint one of its creatures left behind", async () => {
  await stranded();
  const out = await world.invoke("end_encounter", { outcome: "victory" });
  assert.equal(out.ok, true, out.error);
  assert.equal(holds(kara.id, "restrained"), false, "the restraint outlasted the fight");
});

await test("What the engine still keeps stays refused to the AI: a living crocodile's grip, a web, a trap's hold", async () => {
  const [foe] = await facing("Crocodile");
  await bite(foe);
  const held = await aiCall("clear_condition", { characterId: kara.id, condition: "restrained", reason: "she wants out" });
  assert.match(held.error ?? "", /held by the engine/, "the AI lifted a living crocodile's restraint");
  world.patch(kara.id, { conditions: ["restrained"], conditionMeta: { restrained: { source: foe.id, hold: { name: "webbing", check: { ability: "str", dc: 12 } } } } });
  const web = await aiCall("clear_condition", { characterId: kara.id, condition: "restrained", reason: "she wants out" });
  assert.match(web.error ?? "", /held by the engine/, "the AI lifted a web the engine keeps");
  world.patch(kara.id, { conditions: ["restrained"], conditionMeta: { restrained: { source: "trap-pit-1" } } });
  const trap = await aiCall("clear_condition", { characterId: kara.id, condition: "restrained", reason: "she wants out" });
  assert.match(trap.error ?? "", /held by the engine/, "the AI lifted a trap's hold, whose source is no creature");
});

await test("Swallowed by a behir while a crocodile holds her: the crocodile's grip and restraint end, and the behir's death leaves her free", async () => {
  const [behir, croc] = await facing("Behir", 2);
  world.patch(kara.id, {
    conditions: ["grappled", "restrained"],
    conditionMeta: { grappled: { source: croc.id, escapeDc: 12, others: [{ source: behir.id }] }, restrained: { source: croc.id } },
  });
  const swallowed = await bite(behir, "Swallow");
  assert.ok(holds(kara.id, "swallowed"), JSON.stringify(swallowed.result));
  assert.equal(holds(kara.id, "grappled"), false);
  assert.deepEqual(restrainedBy(kara.id), [behir.id], "the crocodile's restraint stayed on a hero inside the behir");
  const slain = await world.invoke("damage_enemy", { enemyId: behir.id, amount: 200 });
  assert.equal(slain.ok, true, slain.error);
  assert.equal(holds(kara.id, "restrained"), false, `still restrained after the behir died: ${JSON.stringify(world.sheet(kara.id).conditionMeta)}`);
});

await test("grapple-logic: a grip's end names what went, and a restraint is stranded only once its creature lets go", () => {
  const meta = { grappled: { source: "croc", others: [{ source: "frog" }] }, restrained: { source: "croc", others: [{ source: "frog" }] } };
  const out = withoutGrapples(["grappled", "restrained"], meta, (held) => held.source === "croc");
  assert.deepEqual(out.ended, ["grappled", "restrained"]);
  assert.deepEqual(out.meta.restrained, { source: "frog" });
  const creature = (id) => ["croc", "frog"].includes(id);
  assert.deepEqual([...strandedSources(["grappled", "restrained"], meta, creature)], []);
  assert.deepEqual([...strandedSources(["restrained"], { restrained: { source: "croc" } }, creature)], ["croc"]);
  assert.deepEqual([...strandedSources(["restrained"], { restrained: { source: "croc", rounds: 2 } }, creature)], []);
  assert.deepEqual([...strandedSources(["restrained"], { restrained: { source: "pit" } }, creature)], []);
});

finish();
