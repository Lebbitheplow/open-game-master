// A workshop creature with phases fights in them (src/lib/bestiary/phase-logic.ts,
// src/lib/dm/enemy-phase.ts): the bestiary keeps the phases a DM wrote, and a
// blow that crosses a phase's line switches the block on the server, once, with
// one line for the table, the phase on the tracker, and the new block in
// GAME STATE. The model is given no tool and no field for it (#1500, #1501).
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-boss-phases");
const world = await openWorld();
const kit = await combatKit(world);
const campaigns = await import("../src/lib/db/campaigns.ts");
const messages = await import("../src/lib/db/messages.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { buildEncounterState } = await import("../src/lib/dm/turn.ts");
const { buildGameStateBlock } = await import("../src/lib/dm/prompt.ts");
const { getActiveEncounter } = await import("../src/lib/db/encounters.ts");
const route = await world.route("campaigns/[campaignId]/dm/bestiary");
const params = { campaignId: world.campaignId };

const tank = world.addHero({
  name: "Tank", class: "fighter", level: 5, abilities: { str: 16 }, proficiencies: TRAINED,
  maxHp: 300, ac: 10, acOverride: true,
});

async function asDm(run) {
  campaigns.setDmMode(world.campaignId, "human", world.owner.id);
  world.signIn(world.owner);
  try {
    return await run();
  } finally {
    campaigns.setDmMode(world.campaignId, "ai", world.owner.id);
  }
}

const claw = { name: "Claw", toHit: 5, damage: "1d6+3", type: "slashing" };
const lava = { name: "Lava Spit", toHit: 6, damage: "2d8", type: "fire" };
const wyrm = {
  ac: 15,
  maxHp: 100,
  dexMod: 0,
  saveMods: {},
  speed: "40",
  cr: 2,
  attacks: [claw],
  attacksPerTurn: 1,
  traits: [
    "Legendary actions: The creature can take 1 legendary actions a round.",
    "Legendary action: Claw Attack. The wyrm makes one claw attack.",
  ],
  resist: "",
  immune: "",
  vulnerable: "",
  conditionImmune: "",
  size: "Large",
  type: "dragon",
  phases: [
    { name: "Molten Fury", at: 50, ac: 18, attacks: [lava], legendaryActions: 3, resist: "cold", look: "fire-elemental", line: "The wyrm's scales crack and fire pours out." },
    { name: "Last Ember", at: 0, freshHp: 30 },
  ],
};

let monsterId = "";
await test("The bestiary keeps a block's phases as written, and refuses one at 0 hit points without a fresh pool.", async () => {
  const made = await asDm(() => call(route, "POST", { from: "draft", draft: { name: "Ember Wyrm", ...wyrm }, desc: "" }, params));
  assert.equal(made.status, 201, JSON.stringify(made.json));
  monsterId = made.json.monster.id;
  const phases = made.json.monster.draft.stats.phases;
  assert.deepEqual(phases.map((phase) => [phase.name, phase.at, phase.ac ?? null, phase.freshHp ?? null]), [["Molten Fury", 50, 18, null], ["Last Ember", 0, null, 30]]);
  const refused = await asDm(() => call(route, "POST", { from: "draft", draft: { name: "Bad Wyrm", ...wyrm, phases: [{ name: "Rise", at: 0 }] }, desc: "" }, params));
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /fresh pool/);
});

async function spawn() {
  await kit.endFight();
  world.patch(tank.id, { currentHp: 300, conditions: [], conditionMeta: {} });
  await world.beginFight([{ monster: `homebrew:${monsterId}`, count: 1 }], { heroFaces: { [tank.id]: 19 } });
  kit.openField();
  const [enemy] = world.enemies();
  kit.place(tank.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  kit.freshRound();
  return enemy;
}

const lines = () => messages.listRecentMessages(world.campaignId, 30).filter((message) => message.authorType === "system").map((message) => message.content);
// What the engine handed back, as the model reads it.
const hit = async (enemy, amount) => {
  const out = await world.invoke("damage_enemy", { enemyId: enemy.id, amount, type: "slashing", source: "hazard" });
  assert.equal(out.ok, true, out.error);
  return out.result;
};

await test("A blow that leaves it bloodied switches its block once, with one line for the table.", async () => {
  const enemy = await spawn();
  const before = await hit(enemy, 40);
  assert.equal(before.phase, undefined, "above the line nothing changes");
  const out = await hit(enemy, 10);
  assert.match(out.phase, /^The wyrm's scales crack and fire pours out\. The server switched its stat block: AC 18; new attacks: Lava Spit; 3 legendary actions a round; resists cold\./);
  const [after] = world.enemies();
  assert.equal(after.currentHp, 50);
  assert.equal(after.ac, 18);
  assert.equal(after.stats.ac, 18);
  assert.deepEqual(after.stats.attacks.map((attack) => attack.name), ["Lava Spit"]);
  assert.equal(after.stats.resist, "cold");
  assert.equal(after.stats.phaseIndex, 0);
  assert.equal(lines().filter((line) => line === "The wyrm's scales crack and fire pours out.").length, 1);
  // The legendary pool grows by the change at once, to the new count.
  assert.equal(getActiveEncounter(world.campaignId).legendary.pools[enemy.id]?.actions ?? 3, 3);
  // Once: a further blow above 0 says nothing more.
  const again = await hit(enemy, 5);
  assert.equal(again.phase, undefined);
  assert.equal(lines().filter((line) => /fire pours out/.test(line)).length, 1);
});

await test("Every seat sees the phase on the tracker, and its token wears the creature the phase picked.", async () => {
  const seat = activePublicEncounter(world.campaignId);
  const gm = activePublicEncounter(world.campaignId, { enemyNumbers: true });
  for (const view of [seat, gm]) {
    const [enemy] = view.enemies;
    assert.equal(enemy.phase, "Molten Fury");
    assert.match(enemy.face, /\/monster\/fire-elemental\.webp$/);
  }
});

await test("GAME STATE carries the new block and the phase's name, and only once it is in one.", async () => {
  const state = buildEncounterState(world.campaignId, world.sheets());
  const [enemy] = state.enemies;
  assert.equal(enemy.phase, "Molten Fury");
  assert.equal(enemy.ac, 18);
  const block = buildGameStateBlock({ campaign: world.campaign(), members: [], sheets: world.sheets(), encounter: state, recentRolls: [], storySummary: "" });
  assert.match(block, /Lava Spit \+6 \(2d8 fire\)/);
  assert.match(block, /\| phase: Molten Fury/);
  // What the phase's name costs the prompt: a few tokens on one enemy's
  // line, only in a fight where it has changed.
  const { estimateTokens } = await import("../src/lib/dm/context-budget.ts");
  const unnamed = buildGameStateBlock({ campaign: world.campaign(), members: [], sheets: world.sheets(), encounter: { ...state, enemies: state.enemies.map(({ phase: _phase, ...rest }) => rest) }, recentRolls: [], storySummary: "" });
  const cost = estimateTokens(block) - estimateTokens(unnamed);
  assert.ok(cost > 0 && cost <= 8, `the phase line costs ${cost} tokens`);
  // A fresh fight with the same creature has no phase line.
  await spawn();
  const fresh = buildEncounterState(world.campaignId, world.sheets());
  assert.equal(fresh.enemies[0].phase, undefined);
  assert.doesNotMatch(buildGameStateBlock({ campaign: world.campaign(), members: [], sheets: world.sheets(), encounter: fresh, recentRolls: [], storySummary: "" }), /phase:/);
});

await test("A killing blow it has a fresh pool for leaves it standing; past its last phase it dies.", async () => {
  const [enemy] = world.enemies();
  const out = await hit(enemy, 150);
  assert.equal(out.dead, undefined, JSON.stringify(out));
  assert.match(out.phase, /Ember Wyrm rises again: Last Ember\./);
  const [standing] = world.enemies();
  assert.equal(standing.status, "alive");
  assert.equal(standing.currentHp, 30);
  assert.equal(standing.maxHp, 30);
  // Both phases on the way: the bloodied one's block, then the last one.
  assert.equal(standing.ac, 18);
  assert.equal(standing.stats.phaseIndex, 1);
  const last = await hit(standing, 30);
  assert.equal(last.dead, true);
  assert.equal(last.phase, undefined);
});

await test("A creature without phases fights as before.", async () => {
  await kit.endFight();
  world.patch(tank.id, { currentHp: 300, conditions: [], conditionMeta: {} });
  await world.beginFight([{ monster: "goblin", count: 1 }], { heroFaces: { [tank.id]: 19 } });
  const [goblin] = world.enemies();
  const out = await hit(goblin, 3);
  assert.equal(out.phase, undefined);
  assert.equal(activePublicEncounter(world.campaignId).enemies[0].phase, undefined);
});

finish();
