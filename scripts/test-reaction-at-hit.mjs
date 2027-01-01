// A reaction to a hit is taken before the hit's damage is rolled.
//
// SRD 5.1, Reactions: "an instant response to a trigger of some kind". Shield's
// trigger is "when you are hit by an attack", Uncanny Dodge's "when an attacker
// that you can see hits you with an attack", Deflect Missiles' "when you are hit
// by a ranged weapon attack". At a table the GM says the attack hits, the player
// answers, and only then are damage dice picked up. Here the damage landed
// first, and the player chose knowing what the blow had cost them.
//
// Now the attack stops as it hits (src/lib/dm/reaction-at-hit.ts). Every check
// reads a stop, a sheet, a stored roll or what the model was told.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call as modelCall, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

process.env.DM_COMPACT_THRESHOLD ??= "1000000";
const { test, finish } = suite("test-reaction-at-hit");
const world = await openWorld({ campaign: { maxPlayers: 8 }, gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const kit = await combatKit(world);
const { listOpenPendingRolls, publicPendingRoll, createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { saveEncounter } = await import("../src/lib/db/encounters.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { reactionCards } = await import("../src/lib/battlemap/hand-react.ts");
const { turnFromEncounter } = await import("../src/lib/battlemap/hand-table.ts");
const { handleUseReaction } = await import("../src/lib/dm/reaction-tools.ts");
const { openHits } = await import("../src/lib/dm/last-hit.ts");
const { startDmTurn } = await import("../src/lib/dm/turn.ts");
const { subscribe } = await import("../src/lib/events.ts");
const watch = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]/watch");

const flat = { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 16 };
const slots = () => ({ 1: { max: 3, used: 0 } });
const users = {};
const hero = (name, rest) => {
  users[name] = world.addUser(name.toLowerCase());
  return world.addHero({ user: users[name], name, maxHp: 40, proficiencies: TRAINED, abilities: flat, ...rest });
};
// Dexterity 14 and no armour: AC 12 for each.
const mira = hero("Mira", { class: "wizard", level: 5, spellcasting: { ability: "int", slots: slots(), prepared: ["Shield"], known: ["Shield"], cantrips: [] }, equipment: [{ name: "Quarterstaff", qty: 1, equipped: true }] });
const rook = hero("Rook", { class: "rogue", level: 5, equipment: [{ name: "Rapier", qty: 1, equipped: true }], features: [{ name: "Defensive Duelist", source: "feat", level: 4 }, { name: "Uncanny Dodge", source: "class", level: 5 }] });
const sol = hero("Sol", { class: "monk", level: 5, equipment: [{ name: "Quarterstaff", qty: 1, equipped: true }] });
const lark = hero("Lark", { class: "bard", subclass: "College of Lore", level: 5, equipment: [{ name: "Rapier", qty: 1, equipped: true }] });
const grave = hero("Grave", { class: "cleric", subclass: "Grave Domain", level: 6, equipment: [{ name: "Mace", qty: 1, equipped: true }] });
const ember = hero("Ember", { class: "warlock", level: 3, spellcasting: { ability: "cha", slots: slots(), prepared: ["Hellish Rebuke"], known: ["Hellish Rebuke"], cantrips: [] }, equipment: [{ name: "Dagger", qty: 1, equipped: true }] });
const ALL = [mira, rook, sol, lark, grave, ember];
const START = new Map(ALL.map((entry) => [entry.id, structuredClone({ resources: world.sheet(entry.id).resources, spellcasting: world.sheet(entry.id).spellcasting })]));

let here = [];
let foe = null;
let seen = new Set();
// One foe beside the heroes, its turn owed, and only these players at the table.
async function stage(present, stats = {}) {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM last_hits WHERE campaign_id = ?").run(world.campaignId);
  await kit.endFight();
  for (const one of ALL) world.patch(one.id, { currentHp: 40, conditions: [], conditionMeta: {}, concentratingOn: null, ...structuredClone(START.get(one.id)) });
  here.forEach((off) => off());
  here = present.map((one) => subscribe(world.campaignId, () => {}, users[one.name].id));
  await kit.fight(1, { heroFaces: Object.fromEntries(ALL.map((one, at) => [one.id, at + 1])) });
  [foe] = world.enemies();
  kit.setEnemy(foe.id, { stats: { ...DUMMY, ...stats }, maxHp: 40, currentHp: 40 });
  // All of them beside it, so nobody walks and no swing is thrown but the one.
  [[5, 5], [6, 5], [7, 5], [5, 6], [7, 6], [5, 7]].forEach(([x, y], at) => kit.place(ALL[at].id, x, y));
  kit.place(foe.id, 6, 6);
  const encounter = world.encounter();
  saveEncounter({ ...encounter, turnIndex: encounter.order.findIndex((slot) => slot.enemyId === foe.id), turnBudget: null, reactionsUsed: [], legendary: { ...encounter.legendary, due: [foe.id], acted: null } });
  world.clearDice();
  seen = new Set(listRecentRolls(world.campaignId, 400).map((roll) => roll.id));
}

const stops = () => listOpenPendingRolls(world.campaignId).filter((pending) => pending.parkedFor === "watch");
const names = (stop) => publicPendingRoll(stop).watch.choices.map((choice) => choice.name);
const answer = async (stop, who, pick) => {
  world.signIn(users[who.name]);
  const at = pick ? names(stop).indexOf(pick) : -1;
  assert.ok(!pick || at >= 0, `${pick} was not offered: ${names(stop).join(", ")}`);
  const out = await call(watch, "POST", pick ? { shift: true, choice: at } : { pass: true }, { campaignId: world.campaignId, pendingRollId: stop.id });
  await settleQueue(world.campaignId);
  assert.equal(out.status, 200, JSON.stringify(out.body));
};
const rolls = (kind) => listRecentRolls(world.campaignId, 400).filter((roll) => !seen.has(roll.id) && roll.kind === kind);
const hp = (one) => world.sheet(one.id).currentHp;
const reacted = (one) => world.encounter().reactionsUsed.includes(one.id);
const told = () => model.requests.at(-1).messages.filter((message) => message.role === "tool").map((message) => JSON.parse(message.content));
const foeCalls = async (...calls) => {
  model.script([reply({ calls: calls.map(([name, args]) => modelCall(name, args)) }), reply({ text: "The foe presses in." })]);
  world.say("system", "The foe acts.");
  await startDmTurn(world.campaignId);
};
const swing = (target, more = {}) => foeCalls(["enemy_attack", { enemyId: foe.id, targetCharacterId: target.id, ...more }]);
const cardsOf = (one) => {
  const view = activePublicEncounter(world.campaignId);
  const sheet = world.sheet(one.id);
  return reactionCards(sheet, turnFromEncounter(view, sheet, { myTurn: false }), view.lastHits ?? [], listSheets(world.campaignId)).map((card) => card.name);
};
const useReaction = (one, feature, more = {}) => {
  const sheets = listSheets(world.campaignId);
  return handleUseReaction(getCampaignById(world.campaignId), createDmTurn(world.campaignId, [], "ai"), JSON.stringify({ characterId: one.id, feature, ...more }), sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
};

await test("Shield is asked at the hit: no damage is rolled before it, and none after it turns the blow.", async () => {
  await stage([mira]);
  world.dice(10);
  await swing(mira);
  const [stop] = stops();
  assert.ok(stop, "the hit landed with nobody asked");
  assert.equal(stop.reason, `${foe.displayName}'s Club hits Mira (14 to hit).`);
  assert.equal(hp(mira), 40);
  assert.equal(rolls("damage").length, 0, "the damage was rolled before the player chose");
  await answer(stop, mira, "Shield");
  assert.equal(hp(mira), 40);
  assert.equal(rolls("attack").length, 1, "the answered call rolled the attack a second time");
  assert.equal(rolls("attack")[0].total, 14, "the answered call rolled another attack");
  assert.equal(rolls("damage").length, 0, "a hit Shield turned still rolled its damage");
  assert.equal(reacted(mira), true);
  assert.equal(world.sheet(mira.id).spellcasting.slots[1].used, 1);
  const [out] = told();
  assert.equal(out.swings[0].hit, false);
  assert.equal(out.swings[0].reactions[0].by, "Mira");
  assert.doesNotMatch(JSON.stringify(out), /come back/, "the GM is told hit points came back that never went");
});

await test("A hit let land deals its damage, and what answers a hit is not offered or taken again once the damage is known.", async () => {
  await stage([mira]);
  world.dice(10, 6);
  await swing(mira);
  await answer(stops()[0], mira);
  assert.equal(hp(mira), 32);
  assert.equal(reacted(mira), false);
  assert.equal(stops().length, 0, "the same hit stopped the table twice");
  assert.ok(!cardsOf(mira).includes("Shield"), "the Hand dealt Shield again after the damage");
  const late = useReaction(mira, "Shield");
  assert.equal(late.refused, "rules", JSON.stringify(late));
  assert.match(late.error, /offered Shield as that attack hit/);
  assert.equal(hp(mira), 32);
  assert.equal(world.sheet(mira.id).spellcasting.slots[1].used, 0, "the refusal spent a slot");
});

await test("Uncanny Dodge is chosen at the hit, and halves the damage before any of it is taken.", async () => {
  await stage([rook]);
  world.patch(rook.id, { currentHp: 5 });
  world.dice(12, 6);
  await swing(rook);
  const [stop] = stops();
  assert.ok(names(stop).includes("Uncanny Dodge") && names(stop).includes("Defensive Duelist"), names(stop).join(", "));
  await answer(stop, rook, "Uncanny Dodge");
  // 6 + 2 halved: 4, and a rogue at 5 never falls.
  assert.equal(hp(rook), 1);
  assert.ok(!world.sheet(rook.id).conditions.includes("unconscious"));
  assert.equal(reacted(rook), true);
  const [hit] = openHits(world.campaignId, rook.id);
  assert.equal(hit.undecided, undefined, "the hit stayed on record as undecided");
  assert.equal(hit.swings[0].raw, 4);
  assert.deepEqual(hit.swings[0].cuts, ["half"]);
  assert.match(told()[0].swings[0].reactions[0].outcome, /8 damage becomes 4/);
});

await test("Defensive Duelist turns a melee hit its bonus beats, before the damage.", async () => {
  await stage([rook]);
  // 10 + 4 = 14 against AC 12 + 3.
  world.dice(10);
  await swing(rook);
  await answer(stops()[0], rook, "Defensive Duelist");
  assert.equal(hp(rook), 40);
  assert.equal(rolls("damage").length, 0);
});

await test("Deflect Missiles is chosen at the hit and takes its reduction off the damage as it is rolled.", async () => {
  await stage([sol], { attacks: [{ name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", range: "80/320" }] });
  kit.place(foe.id, 6, 1);
  world.dice(12, 6, 1);
  await swing(sol);
  const [stop] = stops();
  assert.ok(stop && names(stop).includes("Deflect Missiles"), stop ? names(stop).join(", ") : "nobody was asked");
  await answer(stop, sol, "Deflect Missiles");
  // 1 + DEX 2 + level 5 = 8 off the 8.
  assert.equal(hp(sol), 40);
  assert.equal(reacted(sol), true);
});

await test("Two swings of a multiattack are asked apart, and a Shield at the first covers the second.", async () => {
  const two = { attacksPerTurn: 2 };
  await stage([mira], two);
  world.dice(10, 3, 11);
  await swing(mira);
  await answer(stops()[0], mira);
  // The first lands for 5 as the call runs on, and the second is asked about.
  const [next] = stops();
  assert.ok(next, "the second hit landed with nobody asked");
  assert.match(next.reason, /\(15 to hit\)/);
  assert.equal(hp(mira), 40, "the call kept the first blow while it waits on the second");
  await answer(next, mira, "Shield");
  assert.equal(hp(mira), 35, "Shield at the second swing took back the first, or let the second land");
  await stage([mira], two);
  world.dice(10);
  await swing(mira);
  world.dice(11);
  await answer(stops()[0], mira, "Shield");
  assert.equal(stops().length, 0);
  assert.equal(hp(mira), 40, "the second swing, 15 against AC 17, hit");
  assert.equal(rolls("attack").length, 2);
});

await test("An ally's Cutting Words is asked at the hit and can turn it; held back then, it still answers the damage.", async () => {
  await stage([lark]);
  world.dice(9);
  await swing(ember);
  const [stop] = stops();
  assert.ok(stop && stop.characterId === lark.id, "the bard was not asked");
  // 9 + 4 = 13 against AC 12: a 4 off it misses.
  world.dice(4);
  await answer(stop, lark, "Cutting Words");
  assert.equal(hp(ember), 40);
  assert.equal(rolls("damage").length, 0);
  assert.equal(world.sheet(lark.id).resources.bardic_inspiration.used, 1);
  await stage([lark]);
  world.dice(9, 6);
  await swing(ember);
  await answer(stops()[0], lark);
  assert.equal(stops().length, 0);
  assert.equal(hp(ember), 32);
  assert.ok(cardsOf(lark).includes("Cutting Words"), "the bard's card for the damage is gone");
  world.dice(4);
  const late = useReaction(lark, "Cutting Words", { targetCharacterId: ember.id });
  assert.equal(late.ok, true, JSON.stringify(late));
  assert.equal(hp(ember), 36, "held back at the roll, the words took the hit away all the same");
});

await test("Two players are asked in turn at one hit, and the dice stay as they fell.", async () => {
  await stage([mira, lark]);
  world.dice(12);
  await swing(mira);
  const [first] = stops();
  assert.equal(first.characterId, mira.id, "the character hit is asked first");
  await answer(first, mira);
  const [second] = stops();
  assert.ok(second && second.characterId === lark.id, "the bard was not asked after her");
  assert.equal(hp(mira), 40);
  // 16 less 5 against AC 12.
  world.dice(5);
  await answer(second, lark, "Cutting Words");
  assert.equal(stops().length, 0);
  assert.equal(hp(mira), 40);
  assert.equal(reacted(mira), false);
  assert.equal(rolls("attack").length, 1);
  assert.equal(rolls("attack")[0].total, 16);
});

await test("A critical turned into a normal hit before the damage rolls a normal hit's dice.", async () => {
  await stage([grave]);
  world.dice(20);
  await swing(ember);
  const [stop] = stops();
  assert.ok(stop && names(stop).includes("Sentinel at Death's Door"), stop ? names(stop).join(", ") : "nobody was asked");
  assert.equal(stop.reason, `${foe.displayName}'s Club hits Ember: a critical hit.`);
  world.dice(6, 6);
  await answer(stop, grave, "Sentinel at Death's Door");
  world.clearDice();
  assert.equal(hp(ember), 32, "the critical's second die was rolled");
  assert.match(told()[0].swings[0].reactions[0].outcome, /no longer as a critical hit/);
});

await test("A reaction to the damage still waits for it: Hellish Rebuke is asked after the hit lands.", async () => {
  await stage([ember]);
  world.dice(12, 3);
  await foeCalls(["enemy_attack", { enemyId: foe.id, targetCharacterId: ember.id }], ["enemy_attack", { enemyId: foe.id, targetCharacterId: ember.id }]);
  assert.equal(hp(ember), 35, "the hit did not land first");
  const [stop] = stops();
  assert.ok(stop && names(stop).some((name) => /Hellish Rebuke/.test(name)), stop ? names(stop).join(", ") : "nobody was asked");
  world.clearDice();
});

await test("Magic Missile asks for Shield before its darts' damage.", async () => {
  await stage([mira], { spells: ["Magic Missile"] });
  await foeCalls(["cast_at_player", { characterId: mira.id, spell: "Magic Missile", damage: "3d4+3", damageType: "force", casterEnemyId: foe.id }]);
  const [stop] = stops();
  assert.ok(stop, "the darts struck with nobody asked");
  assert.equal(hp(mira), 40);
  assert.equal(stop.reason, `${foe.displayName}'s Magic Missile is about to strike Mira.`);
  await answer(stop, mira, "Shield");
  assert.equal(hp(mira), 40);
  assert.equal(rolls("damage").length, 0);
  assert.equal(reacted(mira), true);
});

await test("An opportunity attack in a GM's call asks before its damage too.", async () => {
  // Ember walks for the storyteller (a companion it plays), and the bard may
  // turn the swing the walk draws.
  await stage([lark]);
  const companion = (on) => getDatabase().prepare("UPDATE character_sheets SET is_companion = ? WHERE id = ?").run(on, ember.id);
  companion(1);
  kit.place(ember.id, 6, 7);
  const fight = world.encounter();
  saveEncounter({ ...fight, turnIndex: fight.order.findIndex((slot) => slot.characterId === ember.id), legendary: { ...fight.legendary, due: [], turnStart: ember.id } });
  world.dice(9);
  await foeCalls(["move_token", { token: ember.id, x: 6, y: 9 }]);
  const [stop] = stops();
  assert.ok(stop, `nobody was asked: ${JSON.stringify(told())}`);
  assert.equal(hp(ember), 40);
  world.dice(4);
  await answer(stop, lark, "Cutting Words");
  assert.equal(hp(ember), 40);
  assert.equal(rolls("damage").length, 0);
  assert.match(JSON.stringify(told()), /pulls away, and Lark's Cutting Words turns it aside \(13 to hit\)/);
  companion(0);
});

// A creature the GM narrated and gave nothing to do is played by the server
// after the narration (backstop-calls.ts).
for (const [pick, left] of [["Shield", "nothing lands"], [null, "the blow lands"]]) {
  await test(`A turn the server plays for a creature asks at the hit too, and is over once answered: ${left}.`, async () => {
    await stage([mira]);
    ALL.slice(1).forEach((one, at) => kit.place(one.id, 14, 2 + at * 2));
    world.dice(10);
    await foeCalls();
    await settleQueue(world.campaignId);
    const [stop] = stops();
    assert.ok(stop, "the server's own swing asked nobody");
    assert.equal(stop.watch.calls[0].name, "backstop_enemy_turn");
    assert.equal(rolls("damage").length, 0);
    await answer(stop, mira, pick);
    assert.equal(hp(mira) < 40, pick === null, `${hp(mira)} hit points`);
    assert.equal(rolls("attack").length, 1, "answering played the creature's turn a second time");
    assert.equal(stops().length, 0);
    const { due, acted } = world.encounter().legendary;
    assert.equal(due, undefined, "the creature's turn is still owed");
    assert.deepEqual(acted?.ids, [foe.id]);
  });
}

await test("With nobody at the table to ask, the hit lands and Shield still gives it back afterwards.", async () => {
  await stage([]);
  world.dice(10, 3);
  await swing(mira);
  assert.equal(stops().length, 0);
  assert.equal(hp(mira), 35);
  assert.ok(cardsOf(mira).includes("Shield"));
  const late = useReaction(mira, "Shield");
  assert.equal(late.ok, true, JSON.stringify(late));
  assert.equal(hp(mira), 40);
});

here.forEach((off) => off());
model.close();
finish();
