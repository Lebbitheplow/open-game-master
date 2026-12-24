// The AI DM's request_roll is the console's request_roll.
//
// The AI's turn loop (src/lib/dm/turn.ts) used to carry its own copy of the
// roll, beside the one a person reaches through the console
// (src/lib/dm/invoke-roll.ts), and the copy had drifted: it skipped the
// table's strictness and rolled for the dead. There is one function now, and
// the loop passes it the only two things that differ for a model: the tool
// call a parked roll answers, and the wording of a refusal.
//
// A whole AI turn needs a model, so what is staged here is the call the loop
// makes, with the argument the loop passes. That the loop makes that call,
// and rolls nothing itself, is read from its source.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { abilityMod, suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-ai-rolls");
const { handleRequestRoll } = await import("../src/lib/dm/invoke-roll.ts");
const { createDmTurn, getPendingRoll, listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { triggerEvents } = await import("../src/lib/dm/reaction-triggers.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { heldRollUserIds } = await import("../src/lib/dice/held-rolls.ts");
const { listMembers } = await import("../src/lib/db/campaigns.ts");

// request_roll as the turn loop calls it for the model.
function modelRolls(world, args, toolCallId = "call_1") {
  const campaign = world.campaign();
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = world.sheets();
  const result = handleRequestRoll(
    campaign,
    turn,
    JSON.stringify(args),
    sheets,
    new Map(sheets.map((sheet) => [sheet.id, sheet])),
    heldRollUserIds(campaign.gameSettings.dicePolicy, listMembers(world.campaignId)),
    { toolCallId },
    true,
  );
  return { result, turn };
}

const rolls = (world) => listRecentRolls(world.campaignId, 100);

await test("the turn loop rolls through the shared request_roll and rolls nothing itself", () => {
  // The loop and the modules it is made of (turn-resolve.ts carries a call out).
  const dir = new URL("../src/lib/dm/", import.meta.url);
  const source = ["turn", "turn-resolve", "turn-casts", "turn-cards", "turn-roll-answers", "turn-location", "turn-player-tools", "turn-open", "turn-finalize", "turn-tools", "turn-context", "turn-encounter-state"]
    .map((name) => fs.readFileSync(new URL(`${name}.ts`, dir), "utf8"))
    .join("\n");
  assert.match(source, /handleRequestRoll\(/);
  // The loop resolves a reply's calls in model order (resolveModelCall), and a
  // parked roll still remembers the call it answers.
  assert.match(source, /toolCallId: toolCall\.id \?\? null/);
  for (const own of ["rollExpression(", "insertRoll(", "createPendingRoll(", "resolveRollExpression("]) {
    assert.ok(!source.includes(own), `the turn loop still calls ${own}`);
  }
});

await test("a named difficulty the model sends moves with the table's strictness; a number it sends is the number", async () => {
  for (const [strictness, dc] of [["lenient", 13], ["standard", 15], ["harsh", 17]]) {
    const world = await openWorld({ gameSettings: { gm: { strictness, tone: [] } } });
    const hero = world.addHero({ class: "fighter", abilities: { str: 14 } });
    world.dice(12);
    const named = modelRolls(world, {
      characterId: hero.id, kind: "ability_check", ability: "str", difficulty: "moderate", reason: "a door",
    }).result;
    assert.equal(world.clearDice(), 0);
    assert.equal(named.dc, dc, `${strictness}: ${JSON.stringify(named)}`);
    assert.equal(named.total, 12 + abilityMod(14));
    assert.equal(named.success, 12 + abilityMod(14) >= dc);
    world.dice(12);
    const exact = modelRolls(world, {
      characterId: hero.id, kind: "ability_check", ability: "str", dc: 15, reason: "a door",
    }).result;
    world.clearDice();
    assert.equal(exact.dc, 15, strictness);
  }
});

await test("the dead roll nothing for the model either", async () => {
  const world = await openWorld();
  const hero = world.addHero({ class: "fighter" });
  world.patch(hero.id, {
    currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true },
  });
  const before = rolls(world).length;
  for (const kind of ["ability_check", "saving_throw", "initiative"]) {
    world.dice(15);
    const { result } = modelRolls(world, { characterId: hero.id, kind, ability: "dex", dc: 10, reason: "x" });
    assert.equal(world.clearDice(), 1, `${kind}: a die was rolled for the dead`);
    assert.match(String(result.error), /is dead/, kind);
  }
  assert.equal(rolls(world).length, before);
});

await test("exhaustion and a condition reach the model's roll as they reach the console's", async () => {
  const world = await openWorld();
  const hero = world.addHero({ class: "fighter", abilities: { str: 14, dex: 12 } });
  world.patch(hero.id, { exhaustion: 1 });
  world.dice(17, 5);
  const tired = modelRolls(world, {
    characterId: hero.id, kind: "ability_check", ability: "str", dc: 10, reason: "a climb",
  }).result;
  assert.equal(world.clearDice(), 0, "disadvantage rolls the d20 twice");
  assert.equal(tired.total, 5 + abilityMod(14));
  const viaConsole = await (async () => {
    world.dice(17, 5);
    const out = await world.invoke("request_roll", {
      characterId: hero.id, kind: "ability_check", ability: "str", dc: 10, reason: "a climb",
    });
    world.clearDice();
    return out.result;
  })();
  assert.equal(viaConsole.total, tired.total);
  assert.equal(viaConsole.success, tired.success);

  // Paralysis fails a Dexterity save outright: no die, for either caller.
  world.patch(hero.id, { exhaustion: 0, conditions: ["paralyzed"] });
  const before = rolls(world).length;
  world.dice(20);
  const held = modelRolls(world, {
    characterId: hero.id, kind: "saving_throw", ability: "dex", dc: 10, reason: "a blast",
  }).result;
  assert.equal(world.clearDice(), 1, "a die was rolled");
  assert.equal(held.autoFailed, true, JSON.stringify(held));
  assert.equal(held.success, false);
  assert.equal(rolls(world).length, before);
});

await test("a roll parked for a player's own dice remembers the model's call, and rolls nothing", async () => {
  const world = await openWorld({ gameSettings: { dicePolicy: "real_allowed" } });
  const player = world.addUser("roller");
  const hero = world.addHero({ class: "fighter", user: player });
  setMemberRealDice(world.campaignId, player.id, true);
  const before = rolls(world).length;
  world.dice(15);
  const { result, turn } = modelRolls(world, {
    characterId: hero.id, kind: "ability_check", ability: "str", difficulty: "hard", reason: "a gate",
  }, "call_77");
  assert.equal(world.clearDice(), 1, "the server rolled a roll that was the player's");
  assert.equal(result.parked, true, JSON.stringify(result));
  assert.equal(rolls(world).length, before);
  const [pending] = listOpenPendingRolls(world.campaignId);
  assert.equal(pending.toolCallId, "call_77");
  assert.equal(pending.turnId, turn.id);
  assert.equal(pending.characterId, hero.id);
  assert.equal(pending.dc, 20);
});

// The tool a check is made with is in neither its kind nor its words, and a
// card that waited on the player's dice dropped it: once the dice were in, a
// choice that reads the tool (Psi-Bolstered Knack, for a tool the rogue is
// proficient with) was never offered, though the same check rolled by the
// server offered it.
await test("a tool check parked for a player's own dice keeps its tool, so what reads the tool is offered once the dice are in", async () => {
  const world = await openWorld({ gameSettings: { dicePolicy: "real_allowed" } });
  const player = world.addUser("roller");
  const SKILLED = { skills: ["stealth"], saves: [], expertise: [], languages: ["Common"], tools: ["thieves' tools"], armor: ["light"], weapons: ["simple", "martial"] };
  const hero = world.addHero({ class: "rogue", subclass: "Soulknife", level: 9, user: player, abilities: { dex: 16 }, proficiencies: SKILLED });
  const pendingRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const enter = async (args, face) => {
    const asked = await world.invoke("request_roll", { characterId: hero.id, kind: "ability_check", ability: "dex", dc: 16, reason: "a lock", ...args });
    assert.equal(asked.ok, true, asked.error);
    const [pending] = listOpenPendingRolls(world.campaignId);
    assert.ok(pending && !pending.thrown, "the check waits on the player's dice");
    world.signIn({ id: player.id });
    const entered = await call(pendingRoute, "POST", { dice: [face] }, { campaignId: world.campaignId, pendingRollId: pending.id });
    assert.equal(entered.status, 200, JSON.stringify(entered.json));
    const [waiting] = listOpenPendingRolls(world.campaignId);
    return { parked: pending, offered: (waiting?.thrown?.options ?? []).map((option) => option.id), waiting };
  };
  setMemberRealDice(world.campaignId, player.id, true);
  // 5 + Dexterity + proficiency is 12 against DC 16: a d8 can close it.
  const lock = await enter({ tool: "thieves' tools" }, 5);
  assert.equal(lock.parked.carry?.tool, "thieves' tools", "the card kept the tool");
  assert.deepEqual(lock.offered, ["psi_knack"], "a failed check with a tool the rogue is proficient with");
  if (lock.waiting) {
    assert.equal((await call(await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]/after-roll"), "POST", { keep: true }, { campaignId: world.campaignId, pendingRollId: lock.waiting.id })).status, 200);
  }
  // With no tool the same bare Dexterity check is no proficient check.
  const bare = await enter({}, 5);
  assert.equal(bare.parked.carry?.tool, undefined);
  assert.deepEqual(bare.offered, [], "a bare ability check is not offered it");
});

// The two dice paths share what the server's throw does beside the roll: a
// save asked on a foe's turn goes on record with that foe (Vigilant Rebuke
// answers it), and the model is told the contest it was set against. Dice
// entered at the table did neither.
await test("dice entered for a requested save or contest land as the server's would: the save on record with the foe, the contest told", async () => {
  const world = await openWorld({ gameSettings: { dicePolicy: "real_allowed" } });
  const kit = await combatKit(world);
  const player = world.addUser("roller");
  const hero = world.addHero({ class: "fighter", level: 5, maxHp: 40, user: player });
  await kit.fight(1, { heroFaces: { [hero.id]: 15 } });
  const [enemy] = world.enemies();
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, turnIndex: encounter.order.findIndex((entry) => entry.enemyId === enemy.id), turnBudget: null });
  setMemberRealDice(world.campaignId, player.id, true);
  const pendingRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const enter = async (face) => {
    const [pending] = listOpenPendingRolls(world.campaignId);
    assert.ok(pending && !pending.thrown, "the roll waits on the player's dice");
    world.signIn({ id: player.id });
    const entered = await call(pendingRoute, "POST", { dice: [face] }, { campaignId: world.campaignId, pendingRollId: pending.id });
    assert.equal(entered.status, 200, JSON.stringify(entered.json));
    return getPendingRoll(pending.id);
  };
  const asked = await world.invoke("request_roll", { characterId: hero.id, kind: "saving_throw", ability: "wis", dc: 15, reason: "a frightful glare" });
  assert.equal(asked.result?.parked, true, JSON.stringify(asked));
  await enter(4);
  const [save] = triggerEvents(world.campaignId).filter((event) => event.kind === "save" && event.characterId === hero.id);
  assert.ok(save, "the save entered at the table is on record");
  assert.equal(save.creatureId, enemy.id);
  assert.equal(save.success, false);
  // A contest: the creature's side is thrown by the server as the card is dealt.
  world.dice(10);
  const contested = await world.invoke("request_roll", { characterId: hero.id, kind: "skill_check", skill: "stealth", againstEnemyId: enemy.id, reason: "slipping past" });
  world.clearDice();
  assert.equal(contested.result?.parked, true, JSON.stringify(contested));
  const landed = await enter(12);
  assert.match(landed.combatNote ?? "", /rolled Perception 10;/, "the model is told what the creature rolled");
});

await test("the model has no screen to roll behind: its rolls are the table's", async () => {
  const world = await openWorld();
  const hero = world.addHero({ class: "fighter" });
  for (const visibility of ["dm", "self", "blind"]) {
    world.dice(11);
    const { result } = modelRolls(world, {
      characterId: hero.id, kind: "ability_check", ability: "wis", dc: 10, reason: "a look", visibility,
    });
    world.clearDice();
    assert.equal(typeof result.total, "number", JSON.stringify(result));
    assert.equal(rolls(world).at(-1).visibility, "public", visibility);
  }
});

await test("in a fight the model's attack roll for a character is sent to pc_attack", async () => {
  const world = await openWorld();
  const hero = world.addHero({ class: "fighter" });
  await world.beginFight([{ monster: "goblin", count: 1 }]);
  const before = rolls(world).length;
  world.dice(15);
  const { result } = modelRolls(world, {
    characterId: hero.id, kind: "attack", expression: "1d20+5", reason: "a swing",
  });
  assert.equal(world.clearDice(), 1);
  assert.match(String(result.error), /pc_attack/);
  assert.equal(rolls(world).length, before);
});

await test("with no fight running the model's attack roll rolls nothing: there is nobody to hit", async () => {
  // Qwen3.6-35B rolled one after the last goblin fell, with no expression,
  // and narrated a hit on a goblin already dead.
  const world = await openWorld();
  const hero = world.addHero({ class: "fighter" });
  const before = rolls(world).length;
  world.dice(15);
  for (const args of [{ reason: "a swing" }, { expression: "1d20+5", reason: "a swing" }]) {
    const { result } = modelRolls(world, { characterId: hero.id, kind: "attack", ...args });
    assert.match(String(result.error), /No fight is running/);
    assert.equal(result.refused, "rules");
  }
  assert.equal(world.clearDice(), 1);
  assert.equal(rolls(world).length, before);
});

(await openWorld()).close();
finish();
