// One Flurry of Blows is two strikes and one Eldritch Blast every beam it has,
// whoever makes the call and however few entries it names
// (src/lib/dm/attack-rest.ts). In a full campaign played on 2026-12-28 a
// monk's flurry card only spent the ki and left two more cards to play, a
// warlock's card threw one beam of two, and the GM told the whole of each on
// the one roll there was (#47, #48).
import assert from "node:assert/strict";
import { openWorld, seedDice } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call as callRoute } from "./lib/enforce-campaign.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-declared-whole");
const world = await openWorld({ campaign: { maxPlayers: 6 }, gameSettings: { ttsEnabled: false, dicePolicy: "real_allowed", stages: { compaction: false } } });
const model = await fakeModel();
model.pointAt(world);
const kit = await combatKit(world);
seedDice(48);
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { directCardCalls, intentTools } = await import("../src/lib/dm/intent-logic.ts");
const { repeatsEarlierNarration } = await import("../src/lib/dm/narration-tidy-logic.ts");
const { splitParts } = await import("../src/lib/dm/action-parts-logic.ts");
const { deriveHand } = await import("../src/lib/battlemap/hand.ts");
const { intentBody, composeSentence } = await import("../src/lib/battlemap/hand-play.ts");
const { playedSentenceWords } = await import("../src/lib/battlemap/played-sentence-words.ts");

const isk = world.addHero({
  name: "Isk", class: "monk", subclass: "Way of the Open Hand", level: 5, maxHp: 40, abilities: { dex: 16, wis: 16 }, proficiencies: TRAINED,
  equipment: [{ name: "Quarterstaff", qty: 1, equipped: true }],
});
const wren = world.addHero({
  name: "Wren", class: "warlock", level: 5, maxHp: 40, abilities: { cha: 18 }, proficiencies: TRAINED, equipment: [{ name: "Dagger", qty: 1 }],
  spellcasting: { ability: "cha", slots: { 3: { max: 2, used: 0 } }, known: ["Hex"], prepared: [], cantrips: ["Eldritch Blast"] },
});
const ode = world.addHero({
  name: "Ode", class: "wizard", level: 5, maxHp: 40, abilities: { int: 18 }, proficiencies: TRAINED, equipment: [{ name: "Dagger", qty: 1 }],
  spellcasting: { ability: "int", slots: { 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } }, known: [], prepared: ["Scorching Ray"], cantrips: ["Fire Bolt"], spellbook: ["Scorching Ray"] },
});
const heroes = [isk, wren, ode];

async function stage(whose, count = 1, enemy = {}) {
  await kit.endFight();
  await kit.fight(count);
  for (const hero of heroes) {
    const sheet = world.sheet(hero.id);
    world.patch(hero.id, { resources: Object.fromEntries(Object.entries(sheet.resources ?? {}).map(([id, counter]) => [id, { ...counter, used: 0 }])) });
  }
  world.enemies().forEach((foe, index) => {
    kit.setEnemy(foe.id, { maxHp: 999, currentHp: 999, ...enemy });
    kit.place(foe.id, 4 + index, 4);
  });
  heroes.forEach((hero, index) => kit.place(hero.id, hero === whose ? 5 : 12 + index, hero !== whose ? 14 : whose === isk ? 5 : 10));
  kit.giveTurn(whose.id);
  world.say("dm", "The fight goes on.");
  return world.enemies();
}
const part = (foe, extra = {}) => ({ targetEnemyId: foe.id, ...extra });
const FLURRY = { feature: "Flurry of Blows" };
const attack = async (hero, args) => {
  const out = await world.invoke("pc_attack", { characterId: hero.id, ...args });
  assert.equal(out.ok, true, out.error);
  return out.result;
};
const budget = () => world.encounter().turnBudget;

await test("One Flurry entry is both strikes, with the Open Hand rider named once for the two", async () => {
  const [foe] = await stage(isk);
  // The first strike knocks it prone, so the second rolls two d20s.
  world.dice(15, 4, 15, 4, 15, 4, 1, 15, 15, 4, 1);
  const result = await attack(isk, { attacks: [part(foe), part(foe), part(foe, { ...FLURRY, openHand: "prone" })] });
  world.clearDice();
  assert.equal(result.attacks.length, 4, JSON.stringify(result).slice(0, 400));
  assert.deepEqual(result.attacks.slice(2).map((strike) => strike.weapon), ["Unarmed strike", "Unarmed strike"]);
  assert.ok(result.attacks.slice(2).every((strike) => strike.openHand), JSON.stringify(result.attacks.slice(2)).slice(0, 600));
  assert.equal(world.sheet(isk.id).resources.ki.used, 1, "one ki for the two");
  assert.equal(budget().flurryStrikes, 0);
  assert.equal(result.owed, undefined);
  assert.equal(result.attacksRemaining, undefined, "nothing is left to swing");
});

await test("A flurry that pushes makes both strikes before the creature is sent out of reach", async () => {
  const [foe] = await stage(isk);
  world.dice(15, 4, 15, 4, 15, 4, 15, 4, 1);
  const result = await attack(isk, { attacks: [part(foe), part(foe), part(foe, { ...FLURRY, openHand: "push" }), part(foe, { ...FLURRY, openHand: "push" })] });
  world.clearDice();
  assert.deepEqual(result.attacks.map((strike) => [Boolean(strike.hit), Boolean(strike.openHand)]), [[true, false], [true, false], [true, false], [true, true]], JSON.stringify(result).slice(0, 900));
});

await test("The push a flurry's first strike earned is carried out when the last one misses", async () => {
  const at = (foe) => kit.token(foe.id).x;
  const [foe] = await stage(isk);
  await attack(isk, { attacks: [part(foe), part(foe)] });
  const from = at(foe);
  // A hit, its damage, a miss, and the creature's Strength save: 1 fails.
  world.dice(15, 4, 2, 1);
  const result = await attack(isk, { attacks: [part(foe, { ...FLURRY, openHand: "push" })] });
  world.clearDice();
  assert.deepEqual(result.attacks.map((strike) => strike.hit), [true, false], JSON.stringify(result).slice(0, 900));
  assert.match(JSON.stringify(result.attacks[1]), /the strike before it hit: Open Hand Technique: .* is pushed 15 feet/);
  assert.equal(Math.abs(at(foe) - from), 3, "three squares off");

  // Neither hits: nobody is pushed.
  const [still] = await stage(isk);
  await attack(isk, { attacks: [part(still), part(still)] });
  const stood = at(still);
  world.dice(2, 2, 1);
  await attack(isk, { attacks: [part(still, { ...FLURRY, openHand: "push" })] });
  world.clearDice();
  assert.equal(at(still), stood);
});

await test("A call in the flat shape makes both strikes too, and Stunning Strike asked of one is not spent on the other", async () => {
  const [foe] = await stage(isk);
  await attack(isk, { attacks: [part(foe), part(foe)] });
  const kiBefore = world.sheet(isk.id).resources.ki.used;
  world.dice(15, 4, 20, 15, 4);
  const result = await attack(isk, { targetEnemyId: foe.id, ...FLURRY, stunningStrike: true });
  world.clearDice();
  assert.equal(result.attacks.length, 2, JSON.stringify(result).slice(0, 400));
  assert.equal(world.sheet(isk.id).resources.ki.used, kiBefore + 2, "one ki for the flurry, one for the stun");
  // Read by the guards as the two attacks they were.
  const read = splitParts("pc_attack", { characterId: isk.id, targetEnemyId: foe.id, ...FLURRY }, result);
  assert.deepEqual(read.map((entry) => entry.args.targetEnemyId), [foe.id, foe.id]);
});

await test("One Eldritch Blast entry throws both beams of 5th level, one Scorching Ray entry all three rays, from one slot", async () => {
  let [foe] = await stage(wren);
  const beams = await attack(wren, { attacks: [part(foe, { spell: "Eldritch Blast" })] });
  assert.equal(beams.attacks.length, 2, JSON.stringify(beams).slice(0, 400));
  assert.equal(beams.owed, undefined);
  [foe] = await stage(ode);
  const used = world.sheet(ode.id).spellcasting.slots[2].used;
  const rays = await attack(ode, { targetEnemyId: foe.id, spell: "Scorching Ray", level: 2 });
  assert.equal(rays.attacks.length, 3, JSON.stringify(rays).slice(0, 400));
  assert.equal(world.sheet(ode.id).spellcasting.slots[2].used, used + 1);
});

await test("Beams the call aims at two creatures stay where it aims them", async () => {
  const [one, two] = await stage(wren, 2);
  const beams = await attack(wren, { attacks: [part(one, { spell: "Eldritch Blast" }), part(two, { spell: "Eldritch Blast" })] });
  assert.equal(beams.attacks.length, 2);
  assert.deepEqual(beams.attacks.map((beam) => beam.target), [one.displayName, two.displayName]);
});

await test("The player's word outranks the default: a creature they named and the call has not aimed at keeps its beam", async () => {
  const [one, two] = await stage(wren, 2);
  world.say("player", `I blast ${one.displayName} with one beam and ${two.displayName} with the other.`, wren);
  const first = await attack(wren, { attacks: [part(one, { spell: "Eldritch Blast" })] });
  assert.match(String(first.owed), /^1 Eldritch Blast attack roll paid for and not yet made/, JSON.stringify(first).slice(0, 400));
  const second = await attack(wren, { attacks: [part(two, { spell: "Eldritch Blast" })] });
  assert.equal(second.target, two.displayName);
  assert.equal(second.owed, undefined);
});

await test("So does a creature that shows its weapon, named by its number alone", async () => {
  const [one, two] = await stage(wren, 2);
  const { getDatabase } = await import("../src/lib/db/core.ts");
  getDatabase().prepare(`UPDATE encounter_enemies SET display_name = display_name || ', spear' WHERE id = ?`).run(two.id);
  assert.match(kit.enemy(two.id).displayName, /, spear$/);
  world.say("player", `I blast ${one.displayName} with one beam and ${two.displayName} with the other.`, wren);
  world.dice(15, 5);
  const result = await attack(wren, { attacks: [part(one, { spell: "Eldritch Blast" })] });
  world.clearDice();
  assert.equal(result.attacks?.length ?? 1, 1, JSON.stringify(result).slice(0, 600));
});

await test("The creature falls to the first strike: the second is not thrown at the body, and the answer says it is still to be made", async () => {
  const [one, two] = await stage(isk, 2);
  await attack(isk, { attacks: [part(two), part(two)] });
  kit.setEnemy(one.id, { currentHp: 1 });
  world.dice(18, 4);
  const result = await attack(isk, { attacks: [part(one, FLURRY)] });
  world.clearDice();
  assert.equal(result.error, undefined, JSON.stringify(result).slice(0, 300));
  assert.equal(result.attacks, undefined, "no refused entry nobody declared");
  assert.match(String(result.owed), /^1 Flurry of Blows strike paid for and not yet made/);
  assert.equal(budget().flurryStrikes, 1);
  const rest = await attack(isk, { attacks: [part(two, FLURRY)] });
  assert.equal(rest.target, two.displayName);
  assert.equal(world.sheet(isk.id).resources.ki.used, 1);
});

await test("Physical dice: the player is asked for every strike and beam in turn, and the call is answered with all of them", async () => {
  const submit = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  for (const [hero, entries, made] of [
    [isk, (foe) => [part(foe), part(foe), part(foe, FLURRY)], 4],
    [wren, (foe) => [part(foe, { spell: "Eldritch Blast" })], 2],
  ]) {
    const [foe] = await stage(hero);
    setMemberRealDice(world.campaignId, hero.userId, true);
    const sent = call("pc_attack", { characterId: hero.id, attacks: entries(foe) });
    model.script([reply({ calls: [sent] }), reply({ text: "Blow after blow lands." })]);
    await model.turn(world, `${hero.name} goes all in.`, hero.id, hero.userId);
    world.signIn({ id: hero.userId });
    let d20s = 0;
    for (let guard = 0; guard < 16; guard += 1) {
      const [open, ...more] = listOpenPendingRolls(world.campaignId);
      if (!open) break;
      assert.equal(more.length, 0);
      d20s += open.kind === "attack" ? 1 : 0;
      const answered = await callRoute(submit, "POST", { dice: open.kind === "attack" ? [18] : [3] }, { campaignId: world.campaignId, pendingRollId: open.id });
      assert.equal(answered.status, 200, `${open.kind} ${open.expression}: ${JSON.stringify(answered.body)}`);
    }
    await settleQueue(world.campaignId);
    setMemberRealDice(world.campaignId, hero.userId, false);
    assert.equal(d20s, made, `${hero.name}'s attack rolls`);
    const answer = model.requests.flatMap((request) => request.messages).findLast((message) => message.role === "tool" && message.tool_call_id === sent.id);
    const result = JSON.parse(answer.content);
    assert.equal(result.attacks?.length, made, answer.content.slice(0, 500));
    assert.ok(result.attacks.every((entry) => typeof entry.total === "number" && !entry.awaitingRoll && !entry.queuedBehindRoll), answer.content.slice(0, 500));
  }
});

await test("Physical dice: a strike left over by a creature that fell is said in the call's answer", async () => {
  const submit = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const [one, two] = await stage(isk, 2);
  await attack(isk, { attacks: [part(two), part(two)] });
  kit.setEnemy(one.id, { currentHp: 1 });
  setMemberRealDice(world.campaignId, isk.userId, true);
  const sent = call("pc_attack", { characterId: isk.id, attacks: [part(one, FLURRY)] });
  model.script([reply({ calls: [sent] }), reply({ text: "It folds." })]);
  await model.turn(world, "Isk flurries.", isk.id, isk.userId);
  world.signIn({ id: isk.userId });
  for (let guard = 0; guard < 6; guard += 1) {
    const [open] = listOpenPendingRolls(world.campaignId);
    if (!open) break;
    await callRoute(submit, "POST", { dice: open.kind === "attack" ? [18] : [3] }, { campaignId: world.campaignId, pendingRollId: open.id });
  }
  await settleQueue(world.campaignId);
  setMemberRealDice(world.campaignId, isk.userId, false);
  const answer = model.requests.flatMap((request) => request.messages).findLast((message) => message.role === "tool" && message.tool_call_id === sent.id);
  assert.match(answer.content, /1 Flurry of Blows strike paid for and not yet made/);
  assert.doesNotMatch(answer.content, /queuedBehindRoll/);
});

await test("Physical dice: a push waits for the last strike, and goes ahead when that one misses", async () => {
  const submit = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const [foe] = await stage(isk);
  await attack(isk, { attacks: [part(foe), part(foe)] });
  const from = kit.token(foe.id).x;
  setMemberRealDice(world.campaignId, isk.userId, true);
  await world.invoke("pc_attack", { characterId: isk.id, attacks: [part(foe, { ...FLURRY, openHand: "push" })] });
  world.signIn({ id: isk.userId });
  // The first strike hits and is given its damage, and nobody has moved yet.
  for (const dice of [[18], [3]]) {
    await callRoute(submit, "POST", { dice }, { campaignId: world.campaignId, pendingRollId: listOpenPendingRolls(world.campaignId)[0].id });
    assert.equal(kit.token(foe.id).x, from);
  }
  // The second misses; the creature's Strength save is a 1.
  world.dice(1);
  await callRoute(submit, "POST", { dice: [2] }, { campaignId: world.campaignId, pendingRollId: listOpenPendingRolls(world.campaignId)[0].id });
  world.clearDice();
  setMemberRealDice(world.campaignId, isk.userId, false);
  assert.equal(listOpenPendingRolls(world.campaignId).length, 0);
  assert.equal(Math.abs(kit.token(foe.id).x - from), 3, "three squares off");
});

// ---- the Hand's card ---------------------------------------------------------

const flurryCard = (options = {}) =>
  deriveHand(world.sheet(isk.id), { myTurn: true, inFight: true, actionUsed: true, bonusUsed: false, reactionUsed: false, attacksMade: 2, attacksAllowed: 2 }, options).find((card) => card.id === "feature:ki:flurry");

await test("The Flurry of Blows card aims at a creature, shows what a strike rolls, and asks the Open Hand rider once", () => {
  const card = flurryCard();
  const unarmed = deriveHand(world.sheet(isk.id), undefined, {}).find((entry) => entry.id === "attack:unarmed strike");
  assert.equal(card.target, "enemy");
  assert.equal(card.toHit, unarmed.toHit);
  assert.equal(card.damage, unarmed.damage);
  assert.deepEqual(card.shares, { count: 2, unit: "strike", stack: true });
  assert.deepEqual(card.options.map((option) => [option.id, option.group, option.disabled]), [["openHand:prone", "openHand", null], ["openHand:push", "openHand", null], ["openHand:no reactions", "openHand", null]]);
  // An app on a host that only spends the ki for it keeps the card that says so.
  const old = flurryCard({ flurryAims: false });
  assert.equal(old.target, "none");
  assert.equal(old.roll, "then play Unarmed strike");
});

await test("A monk who may heal in a strike's place still buys the flurry and says which strike is which", async () => {
  const [foe] = await stage(isk);
  const features = world.sheet(isk.id).features;
  world.patch(isk.id, { features: [...features, { name: "Hand of Healing", description: "" }] });
  assert.equal(flurryCard().target, "none");
  const result = await attack(isk, { attacks: [part(foe), part(foe), part(foe, FLURRY)] });
  assert.equal(result.attacks.length, 3);
  assert.match(String(result.owed), /^1 Flurry of Blows strike/);
  world.patch(isk.id, { features });
});

await test("The card is one call the engine makes itself: both strikes at one creature, or one each at two", async () => {
  const [one, two] = await stage(isk, 2);
  const card = flurryCard();
  const aim = (foe) => ({ kind: "enemy", id: foe.id, name: foe.displayName });
  const alone = intentBody(card, aim(one), [], { options: ["openHand:push"] });
  assert.deepEqual(alone.shares, [{ id: one.id, name: one.displayName, count: 2 }]);
  assert.deepEqual(intentTools(alone), ["pc_attack", "use_resource"]);
  assert.deepEqual(directCardCalls(alone, isk.id, { inFight: true }), [
    { name: "pc_attack", args: { characterId: isk.id, attacks: [part(one, { ...FLURRY, openHand: "push" }), part(one, { ...FLURRY, openHand: "push" })] } },
  ]);
  const split = intentBody(card, aim(one), [], { shares: [{ id: two.id, name: two.displayName, count: 1 }] });
  assert.deepEqual(directCardCalls(split, isk.id, { inFight: true })[0].args.attacks.map((strike) => strike.targetEnemyId), [one.id, two.id]);
  assert.equal(composeSentence(card, aim(one), [], { options: ["openHand:push"] }), `I use Flurry of Blows on ${one.displayName} as a bonus action. If it hits, Open Hand Technique pushes them away.`);
  assert.equal(composeSentence(card, aim(one), [], { shares: [{ id: two.id, name: two.displayName, count: 1 }] }), `I use Flurry of Blows on ${one.displayName} (1 strike) and ${two.displayName} (1 strike) as a bonus action.`);
  // The line is read back in the reader's language whole, the rider with it.
  const shown = playedSentenceWords((key, vars) => `<${key.replace(/\{(\w+)\}/g, (_, name) => vars?.[name] ?? "")}>`, "fr", composeSentence(card, aim(one), [], { options: ["openHand:push"] }), alone);
  assert.match(shown, /If it hits, Open Hand Technique pushes them away\./);

  // Played at the table: one card, no model call for the blows.
  await attack(isk, { attacks: [part(one), part(one)] });
  model.script([reply({ text: "Two quick fists drive the dummy back across the flagstones." })]);
  await model.turn(world, composeSentence(card, aim(one), [], {}), isk.id, isk.userId, { intent: intentBody(card, aim(one)) });
  const told = model.requests[0].messages.filter((message) => message.role === "tool").map((message) => JSON.parse(message.content));
  assert.equal(told.at(-1).attacks?.length, 2, JSON.stringify(told.at(-1)).slice(0, 400));
  assert.equal(world.sheet(isk.id).resources.ki.used, 1);
  assert.equal(budget().flurryStrikes, 0);
});

// ---- the telling (#90, the card's half) --------------------------------------

const SAID = "Isk drives a fist into the soldier's ribs and hears the mail creak under the blow. The soldier staggers one step back along the wet stones of the bridge. Rain runs down the lantern glass while the river roars below.";

await test("A card's roll told in nearly the last blow's words is not held back as a reply that resolved nothing", async () => {
  const [foe] = await stage(isk);
  world.say("dm", SAID);
  const again = SAID.replace("one step back", "a step back");
  assert.equal(repeatsEarlierNarration(again, [SAID]), true, "the guard's own reading of the two");
  model.script([reply({ text: again }), reply({ text: "Something else altogether happens on the bridge tonight." })]);
  await model.turn(world, `I attack ${foe.displayName} with my unarmed strike.`, isk.id, isk.userId, {
    intent: { card: "attack", weapon: "Unarmed strike", targetKind: "enemy", targetId: foe.id, targetName: foe.displayName },
  });
  assert.ok(!model.requests.some((request) => request.messages.some((message) => typeof message.content === "string" && /already told|said again|repeat/i.test(message.content) && message.role === "user")), "the reply was sent back");
  assert.equal(model.requests.length, 1, "one telling was enough");
});

model.close();
finish();
