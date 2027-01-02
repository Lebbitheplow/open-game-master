// Issue 1773, second half: a feature that moves another creature lets its
// card pick the creature and then the square, and the spend makes the move,
// as Shadow Walk's does (src/lib/dm/ar-ws-shadow-walk.ts). Before, each of
// these cards was aimed at nobody: the use was paid, and the move waited for
// a second call (move_token) that a table could forget.
//
// Each row is played through both doors. The card: dealt from the board
// facts the server sends (view-tactics.ts ownSquareFacts, whose `moves` is
// willing-move.ts movableNow), offered only the characters that list names,
// sent as the Hand sends it, and leaving no credit behind. The typed request:
// the spend with no square still leaves its credit for move_token.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-paid-move-cards");
const world = await openWorld({ campaign: { maxPlayers: 20 } });
const kit = await combatKit(world);

const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { intentBody, handReady } = await import("../src/lib/battlemap/hand-play.ts");
const { cardTargets } = await import("../src/lib/battlemap/hand-suggest.ts");
const { directCardCall } = await import("../src/lib/dm/intent-logic.ts");
const { ownSquareFacts } = await import("../src/lib/battlemap/view-tactics.ts");
const { featureCredits } = await import("../src/lib/dm/feature-teleport.ts");
const { paidMoveKey } = await import("../src/lib/srd/paid-move-rows.ts");
const { saveEncounter, setEncounterAway, setEncounterSides } = await import("../src/lib/db/encounters.ts");
const { deleteToken, setTokenHidden, setTokenLight } = await import("../src/lib/db/battle-maps.ts");
const { saveZones } = await import("../src/lib/dm/zone-store.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { invokeAsAi } = await import("./lib/enforce-spell-kit.mjs");

const abilities = { str: 16, dex: 16, con: 14, int: 16, wis: 16, cha: 16 };
const hero = (extra) => world.addHero({ user: world.owner, level: 15, abilities, maxHp: 200, proficiencies: TRAINED, ...extra });

const psi = hero({ class: "fighter", subclass: "Psi Warrior" });
const dreams = hero({ class: "druid", subclass: "Circle of Dreams" });
const conjurer = hero({ class: "wizard", subclass: "School of Conjuration" });
const lunar = hero({ class: "sorcerer", subclass: "Lunar Sorcery", level: 18 });
const wanderer = hero({ class: "ranger", subclass: "Fey Wanderer" });
const near = hero({ class: "rogue" });
const far = hero({ class: "rogue" });
// The ones that move their holder alone. `cast`: a leveled spell cast first.
const ALONE = [
  [hero({ class: "sorcerer", subclass: "Shadow Magic", level: 14 }), "Shadow Walk", 120],
  [hero({ class: "monk", subclass: "Way of Shadow" }), "Shadow Step", 60],
  [hero({ class: "sorcerer", subclass: "Storm Sorcery", spellcasting: { ability: "cha", slots: { 1: { max: 4, used: 0 } }, prepared: [], known: ["Mage Armor"], cantrips: [] } }), "Tempestuous Magic", 10, { cast: true }],
  [hero({ class: "aether_channeler" }), "Storm Step", 30],
  [hero({ class: "aeronaut" }), "Grapnel Line", 30],
  [hero({ class: "grave_knight", subclass: "Court of the Wilted Rose" }), "Petal Fall", 30],
  [hero({ class: "occultist", subclass: "Keeper of the Veil" }), "Walk Between", 60],
  [hero({ class: "fighter", race: "Rabbitfolk" }), "Rabbit Hop", 25],
];
const everyone = [psi, dreams, conjurer, lunar, wanderer, near, far, ...ALONE.map(([who]) => who)];

const sheet = (who) => world.sheet(who.id);
const at = (who) => [kit.token(who.id).x, kit.token(who.id).y];

// The holder at (5,5) with the turn, one foe at (5,8), `near` and `far`
// where the test puts them, and the rest of the party out of every reach.
async function stage(who, nearAt, farAt = [5, 14]) {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [who.id]: 19 } });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 300, currentHp: 300 });
  everyone.filter((other) => ![who, near, far].includes(other)).forEach((other, index) => kit.place(other.id, 15 + (index % 4), 12 + Math.floor(index / 4)));
  kit.place(who.id, 5, 5);
  kit.place(enemy.id, 5, 8);
  kit.place(near.id, ...nearAt);
  kit.place(far.id, ...farAt);
  kit.giveTurn(who.id);
  for (const other of everyone) {
    world.patch(other.id, {
      currentHp: 200, conditions: [], conditionMeta: {}, deathSaves: { successes: 0, failures: 0 },
      resources: Object.fromEntries(Object.entries(sheet(other).resources).map(([id, state]) => [id, { ...state, used: 0 }])),
    });
  }
  setEncounterSides(world.encounter().id, {});
  return enemy;
}

const facts = (who) => ownSquareFacts(world.campaign().id, world.encounter(), sheet(who));
const hand = (who, board = facts(who)) => deriveHand(sheet(who), FRESH_TURN, { board });
const chip = (who) => ({ id: who.id, name: sheet(who).name, kind: "ally", note: "" });
// Everyone the aim bar could offer: the party, the holder as "self".
const pools = (who) => ({ enemies: [], dead: [], party: everyone.map((other) => (other === who ? { ...chip(other), kind: "self" } : chip(other))) });
const offered = (who, card) => cardTargets(card, pools(who)).map((target) => target.id);
const usedOf = (who, card) => sheet(who).resources[card.pool]?.used ?? 0;
const lying = (who) => ({ hp: sheet(who).currentHp, conditions: [...sheet(who).conditions].sort(), deathSaves: sheet(who).deathSaves });

// The card played as the Hand sends it: the aim, the square.
async function play(who, card, { aim = null, area, choice } = {}) {
  const choices = { ...(area ? { area } : {}), ...(choice ? { choice } : {}) };
  assert.equal(handReady(card, aim, choices), true, `${card.name}: not ready with ${aim ? "a creature" : "nobody"} and ${area ? "a square" : "no square"}`);
  const body = intentBody(card, aim, [], choices);
  const call = directCardCall(body, who.id, { inFight: true });
  assert.ok(call, `${card.name}: the card makes no call`);
  return { call, out: await world.invoke(call.name, call.args) };
}
const square = (x, y) => ({ at: { x, y } });
const said = (who) => Boolean(world.say("player", "I use it and move them.", who)) || true;
const moveToken = (who, feature, token, x, y) => said(who) && invokeAsAi(world, "move_token", { token, x, y, teleport: true, spell: feature, casterCharacterId: who.id });

await test("Telekinetic Movement: on a board the card picks the creature and the square, offers only who the engine would move, and the spend moves them.", async () => {
  // near 20 feet off; far 45 feet off.
  await stage(psi, [9, 5]);
  const bare = hand(psi, {}).find((entry) => entry.name === "Telekinetic Movement");
  assert.equal(bare.target, "none", "with no board the card is what it was");
  assert.equal(bare.area, undefined);
  assert.deepEqual(facts(psi).moves?.[paidMoveKey("Telekinetic Movement")], [near.id], "who the server says it reaches");
  const card = hand(psi).find((entry) => entry.name === "Telekinetic Movement");
  assert.equal(card.target, "ally");
  assert.equal(card.moves.needs, "both");
  assert.equal(card.area.move, true);
  assert.deepEqual(offered(psi, card), [near.id], "the chips: not the psi warrior, not one 45 feet off");
  assert.equal(handReady(card, null, {}), false, "ready with nothing picked");
  assert.equal(handReady(card, chip(near), {}), false, "ready with no square");
  assert.equal(handReady(card, null, { area: square(9, 2) }), false, "ready with no creature");
  // A square past the feature's 30 feet from the creature: refused, nothing spent.
  const past = await play(psi, card, { aim: chip(near), area: square(16, 5) });
  assert.match(String(past.out.error), /past the 30 ft range.*Nothing was spent/);
  assert.equal(usedOf(psi, card), 0);
  assert.deepEqual(at(near), [9, 5]);
  // A dying friend is pulled out: the square changes and nothing else.
  world.patch(near.id, { currentHp: 0, conditions: ["unconscious", "prone"], deathSaves: { successes: 1, failures: 1 } });
  assert.deepEqual(offered(psi, hand(psi).find((entry) => entry.name === "Telekinetic Movement")), [near.id], "a downed friend is offered");
  const before = lying(near);
  const { call, out } = await play(psi, card, { aim: chip(near), area: square(9, 2) });
  assert.deepEqual(call, { name: "use_resource", args: { characterId: psi.id, resource: "Telekinetic Movement", targetCharacterId: near.id, x: 9, y: 2 } });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.moved, new RegExp(`^${sheet(near).name} goes 15 feet to \\(9,2\\)\\. No movement was spent`));
  assert.deepEqual(at(near), [9, 2]);
  assert.deepEqual(at(psi), [5, 5], "the psi warrior stays");
  assert.equal(usedOf(psi, card), 1);
  assert.deepEqual(lying(near), before, "hit points, conditions and death saves as they were");
  assert.equal(featureCredits(psi.id, "Telekinetic Movement").length, 0, "a credit was left behind");
  assert.equal((await moveToken(psi, "Telekinetic Movement", near.id, 9, 3)).ok, false, "one use, one move");
  // Who is not offered: the dead, one of the other side, one unseen.
  await stage(psi, [9, 5], [7, 5]);
  world.patch(near.id, { currentHp: 0, deathSaves: { successes: 0, failures: 3, dead: true } });
  world.patch(far.id, { conditions: ["invisible"], conditionMeta: { invisible: { rounds: 10 } } });
  assert.deepEqual(facts(psi).moves?.[paidMoveKey("Telekinetic Movement")], [], "the dead and the unseen");
  world.patch(far.id, { conditions: [], conditionMeta: {} });
  setEncounterSides(world.encounter().id, { [far.id]: "foe" });
  const none = hand(psi).find((entry) => entry.name === "Telekinetic Movement");
  assert.deepEqual(offered(psi, none), [], "a character fighting on the other side");
  // Nobody the feature can move: the card is what it was, so the use can be
  // paid for a loose object and the move asked for in words.
  assert.equal(none.target, "none", "nobody in reach");
  assert.equal(none.moves, undefined);
  assert.equal(none.area, undefined);
  assert.equal(handReady(none, null, {}), true);
});

await test("Telekinetic Movement: a typed request is what it was, the credit waiting for move_token.", async () => {
  const enemy = await stage(psi, [9, 5]);
  const out = await world.invoke("use_resource", { characterId: psi.id, resource: "Telekinetic Movement", targetCharacterId: near.id });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.teleport, /move its token with move_token/);
  assert.deepEqual(at(near), [9, 5]);
  assert.equal(featureCredits(psi.id, "Telekinetic Movement").length, 1);
  assert.match(String((await moveToken(psi, "Telekinetic Movement", enemy.id, 6, 8)).error), /is not on .*'s side, so is not willing/);
  assert.equal((await moveToken(psi, "Telekinetic Movement", near.id, 9, 2)).ok, true);
  // A square named with no creature keeps waiting too: nobody is moved.
  await stage(psi, [9, 5]);
  const open = await world.invoke("use_resource", { characterId: psi.id, resource: "Telekinetic Movement", x: 9, y: 2 });
  assert.equal(open.ok, true, open.error);
  assert.deepEqual([at(near), at(psi)], [[9, 5], [5, 5]]);
  assert.equal(featureCredits(psi.id, "Telekinetic Movement").length, 1);
});

await test("Hidden Paths: one card still; with its touch option picked it asks for a creature within 5 feet and its square.", async () => {
  // near beside the druid; far 10 feet off.
  await stage(dreams, [6, 5], [7, 5]);
  const cards = hand(dreams).filter((entry) => entry.intent.resourceId === "Hidden Paths");
  assert.equal(cards.length, 1, `one card: ${cards.map((entry) => entry.name).join(", ")}`);
  const [card] = cards;
  assert.equal(card.id, "feature:sub_hidden_paths", "the card's seat");
  assert.equal(card.cost, "bonus");
  assert.deepEqual(facts(dreams).moves?.[paidMoveKey("Hidden Paths", "touch")], [near.id]);
  assert.deepEqual(card.moves, { needs: "both", among: [near.id], when: "touch" });
  assert.deepEqual(offered(dreams, card), [near.id], "only the creature in touch");
  // The druid's own option goes as it did, with nothing picked; a square
  // picked for it is where the druid goes.
  assert.equal(handReady(card, null, {}), true, "the druid's own option waits for a pick");
  assert.equal(handReady(card, null, { choice: "touch" }), false, "the touch option went with nothing picked");
  assert.equal(handReady(card, chip(near), { choice: "touch" }), false, "the touch option went with no square");
  const { call, out } = await play(dreams, card, { aim: chip(near), area: square(6, 11), choice: "touch" });
  assert.deepEqual(call.args, { characterId: dreams.id, resource: "Hidden Paths", variant: "touch", targetCharacterId: near.id, x: 6, y: 11 });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(at(near), [6, 11], "30 feet");
  assert.deepEqual(at(dreams), [5, 5]);
  assert.equal(usedOf(dreams, card), 1);
  assert.equal(featureCredits(dreams.id, "Hidden Paths").length, 0, "a credit was left behind");
  await stage(dreams, [6, 5]);
  const own = await play(dreams, card, { area: square(5, 13) });
  assert.equal(own.out.ok, true, own.out.error);
  assert.deepEqual([at(dreams), at(near)], [[5, 13], [6, 5]], "the druid's own 40 feet, to the square picked");
  assert.equal(featureCredits(dreams.id, "Hidden Paths").length, 0, "a credit was left behind");
  // Typed: the credit waits, for that creature's token alone.
  await stage(dreams, [6, 5]);
  const typed = await world.invoke("use_resource", { characterId: dreams.id, resource: "Hidden Paths", variant: "touch", targetCharacterId: near.id });
  assert.equal(typed.ok, true, typed.error);
  assert.equal(featureCredits(dreams.id, "Hidden Paths").length, 1);
  assert.match(String((await moveToken(dreams, "Hidden Paths", dreams.id, 5, 2)).error), /Hidden Paths/);
  assert.equal((await moveToken(dreams, "Hidden Paths", near.id, 6, 11)).ok, true);
});

await test("Benign Transposition: the card goes with the creature swapped with, or with the square of the plain jump.", async () => {
  // near 20 feet off; far 45 feet off.
  await stage(conjurer, [9, 5]);
  const find = () => hand(conjurer).find((entry) => entry.name === "Benign Transposition");
  const card = find();
  assert.ok(card, "no card");
  assert.equal(card.moves.needs, "either");
  assert.equal(card.target, "ally");
  assert.deepEqual(offered(conjurer, card), [near.id], "within 30 feet, not the wizard");
  assert.equal(handReady(card, null, {}), false, "ready with nothing picked");
  // The swap: its creature alone, and a square picked beside it is not sent.
  const { call, out } = await play(conjurer, card, { aim: chip(near), area: square(5, 2) });
  assert.deepEqual(call.args, { characterId: conjurer.id, resource: card.intent.resourceId, targetCharacterId: near.id });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual([at(conjurer), at(near)], [[9, 5], [5, 5]], "the two change places");
  assert.equal(featureCredits(conjurer.id, "Benign Transposition").length, 0, "a credit was left behind");
  // The plain jump: its square alone.
  await stage(conjurer, [9, 5]);
  const jump = await play(conjurer, find(), { area: square(5, 2) });
  assert.deepEqual(jump.call.args, { characterId: conjurer.id, resource: card.intent.resourceId, x: 5, y: 2 });
  assert.equal(jump.out.ok, true, jump.out.error);
  assert.deepEqual([at(conjurer), at(near)], [[5, 2], [9, 5]]);
  assert.equal(featureCredits(conjurer.id, "Benign Transposition").length, 0, "a credit was left behind");
  // Nobody in reach: the card is the jump's, aimed at nobody.
  await stage(conjurer, [5, 14]);
  const alone = find();
  assert.equal(alone.target, "none");
  assert.equal(alone.area.move, true);
  assert.equal(handReady(alone, null, {}), false);
  // Typed, with neither: the credit waits for the wizard's own token.
  const typed = await world.invoke("use_resource", { characterId: conjurer.id, resource: "Benign Transposition" });
  assert.equal(typed.ok, true, typed.error);
  assert.equal(featureCredits(conjurer.id, "Benign Transposition").length, 1);
  assert.equal((await moveToken(conjurer, "Benign Transposition", conjurer.id, 5, 2)).ok, true);
});

await test("Crescent Moon: the card picks the sorcerer's square and may pick who comes; both are moved in the spend.", async () => {
  await kit.endFight();
  const chosen = await world.invoke("use_resource", { characterId: lunar.id, resource: "Lunar Phase", variant: "Crescent Moon" });
  assert.ok(chosen.ok || / already; choosing it again changes nothing/.test(chosen.error ?? ""), chosen.error);
  // near beside the sorcerer; far 10 feet off.
  await stage(lunar, [6, 5], [7, 5]);
  const find = () => hand(lunar).find((entry) => entry.intent.resourceId === "Lunar Phenomenon");
  const card = find();
  assert.ok(card, `no card: ${hand(lunar).map((entry) => `${entry.name}/${JSON.stringify(entry.intent)}`).join(", ")} ${JSON.stringify(sheet(lunar).features.filter((f) => /Lunar/.test(f.name)).map((f) => f.name))}`);
  assert.equal(card.moves?.needs, "square", `the card: ${JSON.stringify({ name: card.name, intent: card.intent, target: card.target })}`);
  assert.deepEqual(offered(lunar, card), [near.id], "only the creature within 5 feet");
  assert.equal(handReady(card, chip(near), {}), false, "ready with no square");
  const { call, out } = await play(lunar, card, { aim: chip(near), area: square(15, 5) });
  assert.deepEqual([call.args.targetCharacterId, call.args.x, call.args.y], [near.id, 15, 5]);
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(at(lunar), [15, 5]);
  const [mine, theirs] = [at(lunar), at(near)];
  assert.equal(Math.max(Math.abs(mine[0] - theirs[0]), Math.abs(mine[1] - theirs[1])), 1, "the companion arrives beside them");
  assert.equal(featureCredits(lunar.id, "Lunar Phenomenon").length, 0, "a credit was left behind");
  // Alone: the square is enough.
  await stage(lunar, [6, 5]);
  const solo = await play(lunar, find(), { area: square(15, 5) });
  assert.equal(solo.out.ok, true, solo.out.error);
  assert.deepEqual([at(lunar), at(near)], [[15, 5], [6, 5]]);
  assert.equal(featureCredits(lunar.id, "Lunar Phenomenon").length, 0, "a credit was left behind");
  // Typed, with no square: both credits wait.
  await stage(lunar, [6, 5]);
  const typed = await world.invoke("use_resource", { characterId: lunar.id, resource: "Lunar Phenomenon", variant: "crescent moon", targetCharacterId: near.id });
  assert.equal(typed.ok, true, typed.error);
  assert.equal(featureCredits(lunar.id, "Lunar Phenomenon").length, 2);
});

await test("Misty Wanderer: the card picks the ranger's square and may pick who comes; both are moved in the spend.", async () => {
  // near beside the ranger; far 10 feet off.
  await stage(wanderer, [6, 5], [7, 5]);
  const find = () => hand(wanderer).find((entry) => entry.name === "Misty Wanderer");
  const card = find();
  assert.ok(card, `no card: ${hand(wanderer).map((entry) => entry.name).join(", ")}`);
  assert.equal(card.moves?.needs, "square");
  assert.deepEqual(offered(wanderer, card), [near.id], "only the creature within 5 feet");
  assert.equal(handReady(card, chip(near), {}), false, "ready with no square");
  const { call, out } = await play(wanderer, card, { aim: chip(near), area: square(11, 5) });
  assert.deepEqual([call.args.targetCharacterId, call.args.x, call.args.y], [near.id, 11, 5]);
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(at(wanderer), [11, 5]);
  const [mine, theirs] = [at(wanderer), at(near)];
  assert.equal(Math.max(Math.abs(mine[0] - theirs[0]), Math.abs(mine[1] - theirs[1])), 1, "the creature brought along arrives beside them");
  assert.equal(featureCredits(wanderer.id, "Misty Wanderer").length, 0, "a credit was left behind");
  await stage(wanderer, [6, 5]);
  const solo = await play(wanderer, find(), { area: square(11, 5) });
  assert.equal(solo.out.ok, true, solo.out.error);
  assert.deepEqual([at(wanderer), at(near)], [[11, 5], [6, 5]]);
  // Typed, with no square: both credits wait.
  await stage(wanderer, [6, 5]);
  const typed = await world.invoke("use_resource", { characterId: wanderer.id, resource: "Misty Wanderer", targetCharacterId: near.id });
  assert.equal(typed.ok, true, typed.error);
  assert.equal(featureCredits(wanderer.id, "Misty Wanderer").length, 2);
});

// The light on the fight's board, under a roof, with no lamp on it.
const light = (ambient) => getDatabase().prepare("UPDATE battle_maps SET ambient = ?, outdoors = 0, lights_json = '[]' WHERE id = ?").run(ambient, kit.map().id);

await test("A feature that moves its holder alone picks its square on its card, and the spend makes the step: Shadow Walk, Shadow Step and the rest.", async () => {
  for (const [who, name, feet, { cast } = {}] of ALONE) {
    const find = (board) => deriveHand(sheet(who), cast ? { ...FRESH_TURN, marks: [] } : FRESH_TURN, board ? { board } : {}).find((entry) => entry.name === name);
    const ready = async () => {
      await stage(who, [9, 9]);
      light("dark");
      if (cast) {
        const spell = await world.invoke("use_spell_slot", { characterId: who.id, spell: "Mage Armor", level: 1, targetCharacterId: who.id });
        assert.equal(spell.ok, true, spell.error);
      }
    };
    await ready();
    const bare = find();
    assert.ok(bare, `${name}: no card (${deriveHand(sheet(who), FRESH_TURN, {}).map((entry) => entry.name).join(", ")})`);
    assert.equal(bare.area, undefined, `${name}: off a board the card is what it was`);
    const card = find(facts(who));
    assert.equal(card.area?.move, true, `${name}: no square to pick`);
    assert.equal(card.area.summary, `${feet} ft`, name);
    assert.ok(card.target === "none" || card.target === "self", `${name}: asks for a creature`);
    assert.equal(handReady(card, null, {}), false, `${name}: ready with no square`);
    // One square too far: refused, and nothing was spent.
    const before = JSON.stringify(sheet(who).resources);
    const over = await play(who, card, { area: square(5 + feet / 5 + 1, 5) });
    assert.match(String(over.out.error), /Nothing was spent/, `${name}: ${JSON.stringify(over.out)}`);
    assert.equal(JSON.stringify(sheet(who).resources), before, `${name}: the refusal spent something`);
    assert.deepEqual(at(who), [5, 5], name);
    const to = [5 + Math.min(feet / 5, 9), 5];
    const { call, out } = await play(who, card, { area: square(...to) });
    assert.deepEqual([call.name, call.args.x, call.args.y], ["use_resource", ...to], name);
    assert.equal(out.ok, true, `${name}: ${out.error}`);
    assert.deepEqual(at(who), to, `${name}: the token stayed`);
    assert.equal(featureCredits(who.id, name).length, 0, `${name}: a credit was left behind`);
    // Typed with no square: the credit waits for move_token, as it did.
    await ready();
    const typed = await world.invoke("use_resource", { characterId: who.id, resource: name });
    assert.equal(typed.ok, true, `${name}: ${typed.error}`);
    assert.equal(featureCredits(who.id, name).length, 1, name);
  }
  // Both steps between shadows land out of the light, from the card too.
  for (const [who, name] of ALONE.slice(0, 2)) {
    await stage(who, [9, 9]);
    light("dark");
    setTokenLight(kit.token(near.id).id, 20);
    const card = deriveHand(sheet(who), FRESH_TURN, { board: facts(who) }).find((entry) => entry.name === name);
    const lit = await play(who, card, { area: square(10, 9) });
    assert.match(String(lit.out.error), /in bright light.*Nothing was spent/, `${name}: ${JSON.stringify(lit.out)}`);
    assert.deepEqual(at(who), [5, 5], name);
    setTokenLight(kit.token(near.id).id, 0);
  }
});

await test("An ally on a stat block (an NPC at the party's side, a dominated creature) is offered and moved by its card; a foe and one the GM keeps off the board are not.", async () => {
  const { statBlockTargets } = await import("../src/app/campaigns/[campaignId]/handTargets.ts");
  const foe = await stage(psi, [9, 5]);
  const row = { ...pools(psi), rows: statBlockTargets([{ ...foe, name: foe.displayName }]) };
  const card = () => hand(psi).find((entry) => entry.name === "Telekinetic Movement");
  const chips = () => cardTargets(card(), row).map((target) => target.id);
  assert.deepEqual(chips(), [near.id], "a foe was offered");
  setEncounterSides(world.encounter().id, { [foe.id]: "party" });
  assert.deepEqual(chips(), [near.id, foe.id]);
  const { call, out } = await play(psi, card(), { aim: row.rows[0], area: square(8, 8) });
  assert.deepEqual(call.args, { characterId: psi.id, resource: "Telekinetic Movement", targetEnemyId: foe.id, x: 8, y: 8 });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(at(foe), [8, 8]);
  setTokenHidden(kit.token(foe.id).id, true);
  assert.deepEqual(chips(), [near.id], "a creature off the players' board was offered");
});

await test("A card is refused where move_token is: nothing teleports into or out of a Grounding Rig's area, and nothing is spent.", async () => {
  const layRig = (cells) => {
    const map = kit.map();
    world.patch(far.id, { conditions: ["grounding rig"] });
    saveZones(map.id, [{ id: "rig", spell: "Grounding Rig", casterId: far.id, casterKind: "pc", casterName: sheet(far).name, concentration: false, castRound: 1, slotLevel: null, dc: null, origin: { x: 9, y: 2 }, cells: cells.map(([x, y]) => y * map.width + x), untilRound: null }]);
  };
  const refused = (who, card, out) => {
    assert.match(String(out.error), /nothing teleports there.*Nothing was spent/);
    assert.equal(usedOf(who, card), 0);
  };
  // The creature moved (ar-ws-shadow-walk.ts).
  await stage(psi, [9, 5]);
  layRig([[9, 2]]);
  const movement = hand(psi).find((entry) => entry.name === "Telekinetic Movement");
  refused(psi, movement, (await play(psi, movement, { aim: chip(near), area: square(9, 2) })).out);
  assert.deepEqual(at(near), [9, 5]);
  // The holder, with and without somebody along (feature-move.ts).
  await stage(wanderer, [6, 5]);
  layRig([[9, 2]]);
  const misty = hand(wanderer).find((entry) => entry.name === "Misty Wanderer");
  refused(wanderer, misty, (await play(wanderer, misty, { area: square(9, 2) })).out);
  assert.deepEqual(at(wanderer), [5, 5]);
  // The swap (ar-ws-transposition.ts).
  await stage(conjurer, [9, 5]);
  layRig([[9, 5]]);
  const swap = hand(conjurer).find((entry) => entry.name === "Benign Transposition");
  refused(conjurer, swap, (await play(conjurer, swap, { aim: chip(near) })).out);
  assert.deepEqual([at(conjurer), at(near)], [[5, 5], [9, 5]]);
});

await test("Somebody behind a door, or whom the fight goes on without, is neither offered nor moved.", async () => {
  for (const away of ["door", "elsewhere"]) {
    await stage(conjurer, [9, 5]);
    const fight = world.encounter();
    deleteToken(kit.token(near.id).id);
    saveEncounter(away === "door" ? { ...fight, legendary: { ...fight.legendary, door: [near.id] } } : { ...fight, awayIds: [near.id] });
    if (away === "elsewhere") setEncounterAway(fight.id, [near.id]);
    assert.deepEqual(facts(conjurer).moves?.[paidMoveKey("Benign Transposition")], [], away);
    // Named all the same, in words (fight-away-logic.ts beyondReach, asked of every call).
    const out = await world.invoke("use_resource", { characterId: conjurer.id, resource: "Benign Transposition", targetCharacterId: near.id });
    assert.match(String(out.error), /Nothing was (rolled or )?spent/, `${away}: ${JSON.stringify(out)}`);
    assert.equal(Object.values(sheet(conjurer).resources).some((state) => state.used > 0), false, `${away}: a use was spent`);
  }
});

await test("A card that moves somebody tells its player nothing about a tool's fields: the chips name the creature.", async () => {
  for (const [who, name] of [[wanderer, "Misty Wanderer"], [conjurer, "Benign Transposition"]]) {
    await stage(who, [6, 5]);
    const card = hand(who).find((entry) => entry.name === name);
    assert.ok(card.description.length > 40, `${name}: the card lost its words`);
    assert.doesNotMatch(`${card.rules} ${card.description}`, /target(?:Character|Enemy)Id|\(\s*\)/, name);
  }
});

await finish();
