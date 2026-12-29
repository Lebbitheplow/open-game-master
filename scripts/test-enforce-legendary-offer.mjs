// A boss's legendary actions are used (arc run 2026-12-28, #6). The rule and
// the tool were always there, and in five acts no boss spent one. As a hero's
// turn ends the GM is offered it, in end_turn's result and in GAME STATE, and
// the server spends one attack for what the GM leaves
// (src/lib/dm/legendary-offer.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { readPage, rowOfBlock } from "./lib/srd-bestiary.mjs";

const { test, finish } = suite("test-enforce-legendary-offer");

const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
const { endOwnTurn, handOnEnemyTurns, advanceAfterTurn } = await import("../src/lib/dm/encounter-tools.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { saveEncounter } = await import("../src/lib/db/encounters.ts");
const { normalizeLegendaryState } = await import("../src/lib/dm/legendary-logic.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");

const book = JSON.parse(fs.readFileSync(new URL("../src/lib/rulebook/srd-5.1.json", import.meta.url), "utf8"));
function srd(title) {
  const page = book.pages.find((entry) => entry.title === title && entry.kind === "monster");
  const parsed = parseMonster(rowOfBlock(title, readPage(page.md)));
  return parsed.stats ?? parsed;
}

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const model = await fakeModel();
model.pointAt(world);
const ode = world.addHero({ name: "Ode", maxHp: 300 });
const isk = world.addHero({ name: "Isk", maxHp: 300 });

const pool = (id) => world.encounter().legendary.pools[id]?.actions;
const legendaryNotes = () => listRecentMessages(world.campaignId, 40).filter((line) => line.content.startsWith("Legendary action:")).map((line) => line.content);

// Two heroes beside a dragon that goes after both, Ode's turn begun.
async function dragonFight({ title = "Adult Black Dragon", heroFaces = { [ode.id]: 19, [isk.id]: 15 }, enemyFace = 1 } = {}) {
  await kit.endFight();
  await kit.fight(1, { heroFaces, enemyFace });
  const [foe] = world.enemies();
  const stats = srd(title);
  kit.setEnemy(foe.id, { ac: stats.ac, maxHp: stats.maxHp, stats });
  for (const [at, hero] of [ode, isk].entries()) {
    world.patch(hero.id, { currentHp: 300, conditions: [], conditionMeta: {} });
    kit.place(hero.id, 5 + at, 5);
  }
  kit.place(foe.id, 5, 6);
  kit.giveTurn(ode.id);
  return world.enemies()[0];
}

await test("end_turn offers it at the moment, with its options and what is left, and what the GM leaves the server spends: one attack, told to the table", async () => {
  const foe = await dragonFight();
  const before = legendaryNotes().length;
  model.script([
    reply({ calls: [call("end_turn", { characterId: ode.id })] }),
    reply({ text: "Ode steps back, breathing hard." }),
  ]);
  await model.turn(world, "I end my turn.", ode.id);
  const [ended] = model.results(model.requests[1]);
  assert.match(ended.result.note ?? "", new RegExp(`\\[enemyId=${foe.id}\\] may take ONE legendary action now, as Ode's turn ends: legendary_action with Detect, Tail Attack, Wing Attack \\(costs 2\\) \\(3 left\\)`), JSON.stringify(ended.result));
  assert.equal(legendaryNotes().length, before + 1, "one attack, said once");
  assert.match(legendaryNotes().at(-1), /^Legendary action: .+ attacks (Ode|Isk) with Tail/);
  assert.equal(pool(foe.id), 2, "one spent of three");
  assert.equal(world.encounter().legendary.offer, undefined, "and the offer is closed");
});

await test("One the GM takes is the one: the server spends no second", async () => {
  const foe = await dragonFight();
  const before = legendaryNotes().length;
  model.script([
    reply({ calls: [call("end_turn", { characterId: ode.id })] }),
    reply({ calls: [call("legendary_action", { enemyId: foe.id, action: "Tail Attack", targetCharacterId: isk.id })] }),
    reply({ text: "The tail sweeps round at Isk." }),
  ]);
  await model.turn(world, "I end my turn.", ode.id);
  assert.equal(model.results(model.requests[1])[0].result.ok, true, "the turn ended");
  const taken = model.results(model.requests[2]).at(-1).result;
  assert.equal(taken.error, undefined, JSON.stringify(taken));
  assert.equal(legendaryNotes().length, before);
  assert.equal(pool(foe.id), 2);
});

await test("One the GM spent just before ending the turn is that end's: none is offered again", async () => {
  const foe = await dragonFight();
  const before = legendaryNotes().length;
  model.script([
    reply({ calls: [call("legendary_action", { enemyId: foe.id, action: "Detect" })] }),
    reply({ calls: [call("end_turn", { characterId: ode.id })] }),
    reply({ text: "Its head turns, listening." }),
  ]);
  await model.turn(world, "I end my turn.", ode.id);
  const ended = model.results(model.requests[2]).at(-1).result;
  assert.equal(ended.ok, true, JSON.stringify(ended));
  assert.doesNotMatch(ended.note, /legendary/);
  assert.equal(legendaryNotes().length, before);
  assert.equal(pool(foe.id), 2);
});

await test("After the player's own End Turn the GM's next turn reads it in GAME STATE, and its close spends it", async () => {
  const foe = await dragonFight();
  const before = legendaryNotes().length;
  assert.equal(endOwnTurn(world.campaignId, world.sheet(ode.id).userId), true);
  assert.deepEqual(world.encounter().legendary.offer, { after: "Ode", ids: [foe.id] });
  model.script([reply({ text: "The dragon's eyes slide to Isk." })]);
  await model.turn(world, "(Isk watches.)", isk.id);
  assert.match(JSON.stringify(model.requests[0].messages), /may take ONE legendary action now, as Ode's turn ends/);
  assert.equal(legendaryNotes().length, before + 1);
  assert.equal(pool(foe.id), 2);
});

await test("With its own turn next (one hero, one boss) it still answers the hero's turn, from what the last round left it, and starts its turn with all three", async () => {
  const foe = await dragonFight();
  kit.giveTurn(isk.id);
  const live = world.encounter();
  saveEncounter({ ...live, legendary: { ...live.legendary, pools: { [foe.id]: { actions: 1, resistances: 3 } } } });
  const before = legendaryNotes().length;
  model.script([
    reply({ calls: [call("end_turn", { characterId: isk.id })] }),
    reply({ text: "Isk falls back." }),
  ]);
  await model.turn(world, "I end my turn.", isk.id);
  const note = model.results(model.requests[1])[0].result.note;
  assert.match(note, /as Isk's turn ends and before its own: legendary_action with Detect, Tail Attack \(1 left\)/);
  assert.doesNotMatch(note, /Wing Attack/, "one left does not pay for two");
  const lines = listRecentMessages(world.campaignId, 4).map((line) => line.content);
  const tail = lines.findIndex((line) => line.startsWith("Legendary action:"));
  const own = lines.findIndex((line) => line.startsWith("Skipped enemy turns resolve automatically:"));
  assert.equal(legendaryNotes().length, before + 1);
  assert.ok(tail >= 0 && own > tail, `the tail, then its own turn: ${lines.join(" | ")}`);
  assert.equal(pool(foe.id), 3, "its own turn gave all three back");
});

await test("None left, held fast, or nobody in reach: nothing is offered or nothing is spent, and nothing is said", async () => {
  let foe = await dragonFight();
  const before = legendaryNotes().length;
  let live = world.encounter();
  saveEncounter({ ...live, legendary: { ...live.legendary, pools: { [foe.id]: { actions: 0, resistances: 3 } } } });
  assert.equal(endOwnTurn(world.campaignId, world.sheet(ode.id).userId), true);
  assert.equal(world.encounter().legendary.offer, undefined, "none left");

  foe = await dragonFight();
  kit.setEnemy(foe.id, { conditions: ["stunned"] });
  assert.equal(endOwnTurn(world.campaignId, world.sheet(ode.id).userId), true);
  assert.equal(world.encounter().legendary.offer, undefined, "stunned");

  foe = await dragonFight();
  kit.setEnemy(foe.id, { conditions: [] });
  kit.place(foe.id, 14, 11);
  assert.equal(endOwnTurn(world.campaignId, world.sheet(ode.id).userId), true);
  live = world.encounter();
  assert.deepEqual(live.legendary.offer?.ids, [foe.id]);
  advanceAfterTurn(world.campaign(), createDmTurn(world.campaignId, []));
  assert.equal(pool(foe.id) ?? 3, 3, "out of its reach the action is kept");
  assert.equal(legendaryNotes().length, before);
});

await test("At a person's table their cards are open at that moment, its own turn next included, and the server plays one only when asked to play the rest", async () => {
  const { enemyActionsView } = await import("../src/lib/dm/enemy-actions-view.ts");
  const gm = world.addUser("gm");
  const status = world.campaign().status;
  campaigns.setCampaignStatus(world.campaignId, "lobby");
  assert.ok(campaigns.joinByInviteCode(gm.id, world.campaign().inviteCode).campaign);
  campaigns.setCampaignStatus(world.campaignId, status);
  campaigns.setDmMode(world.campaignId, "human", gm.id);
  const foe = await dragonFight();
  kit.giveTurn(isk.id);
  const before = legendaryNotes().length;
  assert.equal(endOwnTurn(world.campaignId, world.sheet(isk.id).userId), true);
  const legendary = enemyActionsView(world.encounter(), world.enemies()[0]).legendary;
  assert.equal(legendary?.left, 3, "the cards are there before its own turn");
  assert.equal(legendaryNotes().length, before, "the server took none by itself");
  assert.equal(handOnEnemyTurns(world.campaign(), createDmTurn(world.campaignId, []), true), null);
  assert.equal(legendaryNotes().length, before + 1);
  assert.ok(foe);
});

await test("The offer survives being stored, and a broken one reads as none", () => {
  const offer = { after: "Ode", ids: ["a"], used: ["b"], spare: { a: 2 } };
  assert.deepEqual(normalizeLegendaryState(JSON.parse(JSON.stringify({ pools: {}, offer }))).offer, offer);
  assert.equal(normalizeLegendaryState({ pools: {}, offer: { ids: "a" } }).offer, undefined);
});

model.close();
finish();
