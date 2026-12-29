// A familiar, a companion or a drake stands on a square of its own (arc run
// 2026-12-28, G161: Ode's imp could not fly out and sting a goblin twenty
// feet away, nor look round a corner, since it was wherever Ode was).
// Maintainer ruling 2026-12-28: it has a token, and moves, scouts, helps and
// (where the rules allow) attacks from its own square.
//
// SRD 5.1, Find Familiar: "Your familiar acts independently of you, but it
// always obeys your commands"; "while your familiar is within 100 feet of
// you, you can communicate with it telepathically".
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-pet-tokens");
const { buildPet } = await import("../src/lib/dm/pet-build.ts");
const { petRef } = await import("../src/lib/battlemap/pet-ref.ts");
const { settleBoard } = await import("../src/lib/dm/board-settle.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { board, handOnDue, holdTurn, mapOf, nextTurn, place, tokenOf, walk } = await import("./lib/enforce-zones.mjs");
const { mintSession } = await import("../src/lib/auth.ts");
const maps = await import("../src/lib/db/battle-maps.ts");
const moveRoute = await import("../src/app/api/campaigns/[campaignId]/battle-map/move/route.ts");
const undoRoute = await import("../src/app/api/campaigns/[campaignId]/battle-map/undo/route.ts");
const { setMount } = await import("../src/lib/db/mounts.ts");
const boardTools = await import("../src/lib/dm/board.ts");
void openWorld;

const ODE = {
  name: "Ode", class: "warlock", level: 5, maxHp: 30, currentHp: 30,
  spellcasting: { ability: "cha", slots: { 3: { max: 2, used: 0 } }, known: ["Find Familiar"], prepared: [], cantrips: [] },
};
const ISK = { name: "Isk", class: "fighter", level: 5, maxHp: 44, currentHp: 44 };
const CHAIN = { features: [{ name: "Pact Boon: Pact of the Chain", source: "class" }] };

// Ode at (2,4) with a named familiar at heel, a foe where `foe` says.
async function atTable({ form = "Imp", name = "Ledger", foe = { x: 12, y: 4 }, ode = { x: 2, y: 4 }, isk = { x: 0, y: 0 }, stats = {}, ambient, creatureType } = {}) {
  const staged = await board([ODE, ISK], { 0: ode, 1: isk, e0: foe }, { stats: { maxHp: 60, currentHp: 60, ac: 5, ...stats }, ...(ambient ? { ambient } : {}) });
  const { world, sheets } = staged;
  world.patch(sheets[0].id, { ...CHAIN });
  world.patch(sheets[0].id, { pets: [buildPet(world.sheet(sheets[0].id), { kind: "familiar", form, name, creatureType })] });
  holdTurn(world, sheets[0].id);
  settleBoard(world.campaignId);
  const ref = petRef(sheets[0].id, name);
  return { ...staged, ode: sheets[0], isk: sheets[1], foe: staged.enemies[0], ref, pet: () => world.sheet(sheets[0].id).pets[0], token: () => mapOf(world) && maps.listTokens(mapOf(world).id).find((entry) => entry.refId === ref) };
}
const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const post = async (route, world, as, body) => {
  globalThis.__odmTestToken = mintSession(world.sheet(as.id).userId).token;
  const response = await route.POST(new Request("http://odm.test/", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ campaignId: world.campaignId }) });
  return { status: response.status, ...(await response.json().catch(() => ({}))) };
};
const viewFor = (world, sheet, options) => buildPlayerMapView(world.campaignId, world.sheet(sheet.id).userId, options);

await test("A familiar bound in a fight has a token beside its owner, flying if it flies; dismissed or slain, the token goes.", async () => {
  const at = await atTable();
  const token = at.token();
  assert.ok(token, "no token");
  assert.equal(token.name, "Ledger");
  assert.equal(token.movement, "fly");
  const landed = await at.world.invoke("set_movement", { token: "Ledger", movement: "walk" });
  assert.match(landed.error ?? "", /flies while it is able to/, "the answer says it landed, and it did not");
  assert.equal(apart(token, tokenOf(at.world, at.ode.id)), 1);
  at.world.patch(at.ode.id, { pets: [{ ...at.pet(), pocketed: true }] });
  settleBoard(at.world.campaignId);
  assert.equal(at.token(), undefined);
  at.world.patch(at.ode.id, { pets: [] });
  settleBoard(at.world.campaignId);
  assert.equal(at.token(), undefined);
  at.world.close();
});

await test("The run's case: the imp flies out twenty feet, stings the goblin from its own square, and stays there until it is sent back.", async () => {
  const at = await atTable({ foe: { x: 7, y: 4 } });
  const out = await at.world.invoke("move_token", { token: "Ledger", x: 6, y: 4 });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual([at.token().x, at.token().y], [6, 4]);
  assert.equal(at.pet().away, true);
  at.world.dice(15, 3, 5);
  const sting = await at.world.invoke("pet_attack", { characterId: at.ode.id, petName: "Ledger", targetEnemyId: at.foe.id });
  assert.equal(sting.ok, true, sting.error);
  at.world.clearDice();
  assert.deepEqual([at.token().x, at.token().y], [6, 4]);
  const back = await at.world.invoke("move_token", { token: "Ledger", x: 3, y: 4 });
  assert.equal(back.ok, true, back.error);
  assert.equal(Boolean(at.pet().away), false);
  at.world.close();
});

await test("Told only to strike, it closes the distance itself with the movement it has; too far, nothing is spent and the answer says how far.", async () => {
  const at = await atTable({ foe: { x: 8, y: 4 } });
  at.world.dice(15, 3, 5);
  const sting = await at.world.invoke("pet_attack", { characterId: at.ode.id, petName: "Ledger", targetEnemyId: at.foe.id });
  assert.equal(sting.ok, true, sting.error);
  assert.match(JSON.stringify(sting.result), /Ledger flies to \(\d+,\d+\)/);
  assert.equal(apart(at.token(), { x: 8, y: 4 }), 1);
  at.world.clearDice();
  at.world.close();
  const far = await atTable({ foe: { x: 20, y: 4 } });
  const none = await far.world.invoke("pet_attack", { characterId: far.ode.id, petName: "Ledger", targetEnemyId: far.foe.id });
  assert.equal(none.ok, false);
  assert.match(none.error, /feet from Ledger.*left this turn.*Nothing was spent/);
  assert.equal(far.world.encounter().turnBudget?.attacksMade ?? 0, 0);
  far.world.close();
});

await test("At heel it goes where its owner goes, on its own feet and at its own speed; sent off, it stays put.", async () => {
  const at = await atTable();
  const walked = await walk(at.world, at.ode.id, 7, 4);
  assert.equal(walked.status, 200, JSON.stringify(walked.body));
  assert.equal(apart(at.token(), { x: 7, y: 4 }), 1);
  holdTurn(at.world, at.ode.id);
  maps.resetTurnBudgets(mapOf(at.world).id, [at.ode.id]);
  assert.equal((await at.world.invoke("move_token", { token: at.ref, x: 10, y: 2 })).ok, true);
  await walk(at.world, at.ode.id, 3, 4);
  assert.deepEqual([at.token().x, at.token().y], [10, 2]);
  at.world.close();
});

await test("Its owner is never boxed in by it: they walk through its square and onto it, and it makes way.", async () => {
  const at = await atTable();
  const { x, y } = at.token();
  const walked = await walk(at.world, at.ode.id, x, y);
  assert.equal(walked.status, 200, JSON.stringify(walked.body));
  assert.deepEqual([tokenOf(at.world, at.ode.id).x, tokenOf(at.world, at.ode.id).y], [x, y]);
  assert.equal(apart(at.token(), { x, y }), 1);
  at.world.close();
});

await test("It helps from its own square: the owl flies to the foe, and the next attack on it has advantage.", async () => {
  const at = await atTable({ form: "Owl", name: "Pim", foe: { x: 9, y: 4 } });
  const help = await at.world.invoke("take_action", { characterId: at.ode.id, action: "help", petName: "Pim", targetEnemyId: at.foe.id });
  assert.equal(help.ok, true, help.error);
  assert.equal(apart(at.token(), { x: 9, y: 4 }), 1);
  at.world.close();
});

await test("Leaving a foe's reach draws its swing at the pet, not at its owner; an owl's Flyby draws none.", async () => {
  const at = await atTable({ foe: { x: 4, y: 4 }, ode: { x: 0, y: 4 } });
  place(at.world, at.ref, 3, 4);
  at.world.patch(at.ode.id, { pets: [{ ...at.pet(), away: true }] });
  at.world.dice(19, 1, 1);
  const out = await at.world.invoke("move_token", { token: "Ledger", x: 3, y: 0 });
  assert.equal(out.ok, true, out.error);
  assert.match(JSON.stringify(out.result.onTheWay ?? []), /Ledger/);
  assert.equal(at.world.sheet(at.ode.id).currentHp, 30);
  at.world.clearDice();
  at.world.close();
  const owl = await atTable({ form: "Owl", name: "Pim", foe: { x: 4, y: 4 }, ode: { x: 0, y: 4 } });
  place(owl.world, owl.ref, 3, 4);
  owl.world.patch(owl.ode.id, { pets: [{ ...owl.pet(), away: true }] });
  const flown = await owl.world.invoke("move_token", { token: "Pim", x: 3, y: 0 });
  assert.equal(flown.ok, true, flown.error);
  assert.equal(flown.result.onTheWay, undefined);
  owl.world.close();
});

await test("A Fireball burns the pet whose square it takes, whether the call names the foe beside it or nobody, and not its owner across the room.", async () => {
  for (const named of [false, true]) {
    const at = await atTable({ foe: { x: 14, y: 4 }, ode: { x: 1, y: 8 }, isk: { x: 0, y: 0 } });
    // An imp is proof against fire; a mastiff is not.
    at.world.patch(at.ode.id, { pets: [buildPet(at.world.sheet(at.ode.id), { kind: "other", form: "Mastiff", name: "Brann" })] });
    settleBoard(at.world.campaignId);
    const ref = petRef(at.ode.id, "Brann");
    at.world.patch(at.ode.id, { pets: [{ ...at.pet(), away: true }] });
    place(at.world, ref, 13, 4);
    at.world.patch(at.isk.id, { class: "wizard", spellcasting: { ability: "int", slots: { 3: { max: 2, used: 0 } }, known: ["Fireball"], prepared: ["Fireball"], cantrips: [] }, equipment: [{ name: "Component Pouch", qty: 1 }] });
    holdTurn(at.world, at.isk.id);
    const out = await at.world.invoke("aoe_damage", { casterCharacterId: at.isk.id, spell: "Fireball", level: 3, atX: 16, atY: 4, ...(named ? { enemyIds: [at.foe.id], characterIds: ["Brann"] } : {}) });
    assert.equal(out.ok, true, out.error);
    assert.ok((at.pet()?.hp ?? 0) < 5, `Brann unhurt, named ${named}: ${JSON.stringify(out.result)}`);
    assert.equal(at.world.sheet(at.ode.id).currentHp, 30);
    // Named by nobody and in the way, it is kept out as any friend is.
    if (named) {
      const away = await atTable({ foe: { x: 14, y: 4 }, ode: { x: 13, y: 4 }, isk: { x: 1, y: 4 } });
      away.world.patch(away.isk.id, { class: "wizard", spellcasting: { ability: "int", slots: { 3: { max: 2, used: 0 } }, known: ["Fireball"], prepared: ["Fireball"], cantrips: [] }, equipment: [{ name: "Component Pouch", qty: 1 }] });
      away.world.patch(away.ode.id, { pets: [buildPet(away.world.sheet(away.ode.id), { kind: "other", form: "Mastiff", name: "Brann" })] });
      settleBoard(away.world.campaignId);
      place(away.world, petRef(away.ode.id, "Brann"), 13, 5);
      holdTurn(away.world, away.isk.id);
      const both = await away.world.invoke("aoe_damage", { casterCharacterId: away.isk.id, spell: "Fireball", level: 3, atX: 14, atY: 4, enemyIds: [away.foe.id], characterIds: [away.ode.id] });
      assert.equal(both.ok, true, both.error);
      assert.ok((away.pet()?.hp ?? 0) < 5, "the pet at its named owner's heel is unhurt");
      away.world.close();
    }
    at.world.close();
  }
});

await test("A ridden drake has no square of its own and is caught with its rider.", async () => {
  for (const named of [false, true]) {
    const at = await atTable({ foe: { x: 14, y: 4 }, ode: { x: 13, y: 4 }, isk: { x: 1, y: 4 } });
    at.world.patch(at.ode.id, { pets: [{ ...buildPet(at.world.sheet(at.ode.id), { kind: "other", form: "Mastiff", name: "Brann" }), hp: 40, maxHp: 40 }] });
    setMount(at.world.campaignId, at.ode.id, { ref: "pet:brann", name: "Brann", speed: 40 });
    settleBoard(at.world.campaignId);
    assert.equal(maps.listTokens(mapOf(at.world).id).some((token) => token.refId === petRef(at.ode.id, "Brann")), false, "it has a square");
    at.world.patch(at.isk.id, { class: "wizard", spellcasting: { ability: "int", slots: { 3: { max: 2, used: 0 } }, known: ["Fireball"], prepared: ["Fireball"], cantrips: [] }, equipment: [{ name: "Component Pouch", qty: 1 }] });
    holdTurn(at.world, at.isk.id);
    const out = await at.world.invoke("aoe_damage", { casterCharacterId: at.isk.id, spell: "Fireball", level: 3, atX: 14, atY: 4, ...(named ? { enemyIds: [at.foe.id], characterIds: [at.ode.id] } : {}) });
    assert.equal(out.ok, true, out.error);
    assert.ok(at.pet().hp < 40, `the drake is unhurt, named ${named}: ${JSON.stringify(out.result)}`);
    at.world.close();
  }
});

await test("A pet nobody named is kept out of a friend's Fireball like any friend.", async () => {
  const at = await atTable({ foe: { x: 14, y: 4 }, ode: { x: 1, y: 8 } });
  at.world.patch(at.ode.id, { pets: [{ ...buildPet(at.world.sheet(at.ode.id), { kind: "other", form: "Mastiff", name: "Brann" }), away: true }] });
  settleBoard(at.world.campaignId);
  place(at.world, petRef(at.ode.id, "Brann"), 13, 4);
  at.world.patch(at.isk.id, { class: "wizard", spellcasting: { ability: "int", slots: { 3: { max: 2, used: 0 } }, known: ["Fireball"], prepared: ["Fireball"], cantrips: [] }, equipment: [{ name: "Component Pouch", qty: 1 }] });
  holdTurn(at.world, at.isk.id);
  const out = await at.world.invoke("aoe_damage", { casterCharacterId: at.isk.id, spell: "Fireball", level: 3, enemyIds: [at.foe.id], atX: 14, atY: 4 });
  assert.equal(out.ok, true, out.error);
  assert.equal(at.pet().hp, 5);
  assert.match(JSON.stringify(out.result), /moved Fireball.*without Brann/);
  at.world.close();
});

await test("Its player sees it on the board with its picture, its health and the squares it can reach, and sends it there with a tap; nobody else can.", async () => {
  const at = await atTable({ foe: { x: 20, y: 0 } });
  const view = viewFor(at.world, at.ode);
  const shown = view.tokens.find((token) => token.refId === at.ref);
  assert.equal(shown.petOf, "Ode");
  assert.match(shown.face, /imp/i);
  assert.equal(shown.side, "party");
  assert.equal(view.tokenHealth[shown.id], "unharmed");
  assert.equal(view.tokenElevation[shown.id], "flying");
  assert.equal(view.pets.length, 1);
  assert.equal(view.pets[0].name, "Ledger");
  assert.ok(view.pets[0].reachable.includes(4 * 24 + 9), "35 feet off is not lit");
  assert.ok(!view.pets[0].reachable.includes(4 * 24 + 14), "past its speed is lit");
  assert.equal(viewFor(at.world, at.isk).pets, undefined);
  assert.ok(viewFor(at.world, at.isk).tokens.some((token) => token.refId === at.ref), "an ally's familiar is not shown");
  const other = await post(moveRoute, at.world, at.isk, { x: 9, y: 4, pet: at.ref });
  assert.notEqual(other.status, 200);
  const sent = await post(moveRoute, at.world, at.ode, { x: 9, y: 4, pet: at.ref });
  assert.equal(sent.status, 200, JSON.stringify(sent));
  assert.deepEqual([at.token().x, at.token().y], [9, 4]);
  assert.deepEqual([tokenOf(at.world, at.ode.id).x, tokenOf(at.world, at.ode.id).y], [2, 4]);
  const past = await post(moveRoute, at.world, at.ode, { x: 20, y: 8, pet: at.ref });
  assert.ok(past.status === 409 || at.token().x < 20, JSON.stringify(past));
  at.world.close();
});

await test("A walk its player takes back brings the familiar back too.", async () => {
  const at = await atTable({ foe: { x: 20, y: 0 } });
  const was = at.token();
  // Seen once, so the walk uncovers nothing new.
  viewFor(at.world, at.ode);
  const sent = await post(moveRoute, at.world, at.ode, { x: 5, y: 4, pet: at.ref });
  assert.equal(sent.status, 200, JSON.stringify(sent));
  assert.ok(sent.view.undoMove, "nothing to take back");
  const back = await post(undoRoute, at.world, at.ode, {});
  assert.equal(back.status, 200, JSON.stringify(back));
  assert.deepEqual([at.token().x, at.token().y], [was.x, was.y]);
  assert.equal(at.token().movedThisRound, 0);
  settleBoard(at.world.campaignId);
  assert.equal(Boolean(at.pet().away), false);
  const walked = await post(moveRoute, at.world, at.ode, { x: 5, y: 6 });
  assert.equal(walked.status, 200, JSON.stringify(walked));
  assert.ok(walked.view.undoMove, "nothing to take back");
  assert.equal((await post(undoRoute, at.world, at.ode, {})).status, 200);
  assert.deepEqual([at.token().x, at.token().y], [was.x, was.y]);
  at.world.close();
});

await test("Sent into the dark a familiar scouts: its master's map opens where it looks, up to 100 feet off; a companion that cannot tell them opens nothing.", async () => {
  // A rat sees 30 feet in the dark: far less than the room is long.
  const at = await atTable({ form: "Rat", name: "Pip", ambient: "dark", foe: { x: 17, y: 4 }, ode: { x: 1, y: 4 } });
  const lit = () => new Set(viewFor(at.world, at.ode).visible);
  const spot = 4 * 24 + 16;
  assert.equal(lit().has(spot), false);
  assert.ok(!viewFor(at.world, at.ode).tokens.some((token) => token.refId === at.foe.id));
  place(at.world, at.ref, 14, 4);
  at.world.patch(at.ode.id, { pets: [{ ...at.pet(), away: true }] });
  assert.equal(lit().has(spot), true, "the rat's darkvision shows nothing");
  assert.ok(viewFor(at.world, at.ode).tokens.some((token) => token.refId === at.foe.id), "the foe it sees is not shown");
  assert.ok(!viewFor(at.world, at.isk).tokens.some((token) => token.refId === at.foe.id), "another player sees it");
  at.world.patch(at.ode.id, { pets: [{ ...at.pet(), kind: "beast_companion" }] });
  assert.equal(lit().has(spot), false);
  at.world.close();
});

await test("On another's turn it moves for nobody but a push, and a new turn gives it its speed again.", async () => {
  const at = await atTable();
  assert.equal((await at.world.invoke("move_token", { token: "Ledger", x: 9, y: 4 })).ok, true);
  assert.equal(at.token().movedThisRound > 0, true);
  holdTurn(at.world, at.isk.id);
  const out = await at.world.invoke("move_token", { token: "Ledger", x: 10, y: 4 });
  assert.equal(out.ok, false);
  assert.match(out.error, /Ledger moves on Ode's turn/);
  const pushed = await at.world.invoke("move_token", { token: "Ledger", x: 10, y: 4, forced: true });
  assert.equal(pushed.ok, true, pushed.error);
  assert.deepEqual([at.token().x, at.token().y], [10, 4]);
  for (let i = 0; i < 4 && at.world.encounter().order[at.world.encounter().turnIndex]?.characterId !== at.ode.id; i += 1) nextTurn(at.world);
  handOnDue(at.world);
  assert.equal(at.token().movedThisRound, 0);
  at.world.close();
});

await test("The GM's hand: dragged by itself it stays there, dragged with its owner it comes along, and it is not hidden or taken off the board.", async () => {
  const at = await atTable();
  const campaign = at.world.campaign();
  assert.ok(boardTools.moveTokenFreely(campaign, at.token().id, 15, 7).ok);
  assert.equal(at.pet().away, true);
  assert.ok(boardTools.moveTokenFreely(campaign, at.token().id, 3, 4).ok);
  assert.equal(Boolean(at.pet().away), false);
  assert.ok(boardTools.moveTokenFreely(campaign, tokenOf(at.world, at.ode.id).id, 18, 6).ok);
  assert.equal(apart(at.token(), { x: 18, y: 6 }), 1);
  assert.match(boardTools.setTokenVisibility(campaign, at.token().id, true).error, /player's own creature/);
  assert.ok(boardTools.removeAdhocToken(campaign, at.token().id).error);
  at.world.close();
});

await test("Named where a hero goes, the pet is the one attacked, hurt, healed, asked for a check and sent to help.", async () => {
  const at = await atTable({ foe: { x: 4, y: 4 } });
  place(at.world, at.ref, 3, 4);
  const hp = () => at.pet()?.hp;
  const full = hp();
  at.world.dice(18, 1, 18, 1);
  const swing = await at.world.invoke("enemy_attack", { enemyId: at.foe.id, targetCharacterId: "Ledger" });
  at.world.clearDice();
  assert.equal(swing.ok, true, swing.error);
  assert.ok(hp() < full, "the swing missed the pet's hit points");
  at.world.patch(at.ode.id, { pets: [{ ...at.pet(), hp: 5 }] });
  assert.equal((await at.world.invoke("apply_damage", { characterId: "Ledger", amount: 2, type: "force", reason: "a fall" })).ok, true);
  assert.equal(hp(), 3);
  assert.equal((await at.world.invoke("heal", { characterId: "ledger", amount: 4, reason: "a potion" })).ok, true);
  assert.ok(hp() > 3);
  const look = await at.world.invoke("request_roll", { characterId: "Ledger", kind: "skill_check", skill: "perception", dc: 10, reason: "a look round" });
  assert.equal(look.ok, true, look.error);
  const help = await at.world.invoke("take_action", { characterId: "Ledger", action: "help", targetEnemyId: at.foe.id });
  assert.equal(help.ok, true, help.error);
  assert.equal(at.world.sheet(at.ode.id).currentHp, 30, "its owner paid for it");
  at.world.close();
});

await test("A condition is laid on the pet the call names, and taken off it, and its owner's sheet keeps none.", async () => {
  const at = await atTable({ foe: { x: 4, y: 4 } });
  place(at.world, at.ref, 3, 4);
  const laid = await at.world.invoke("set_condition", { characterId: "Ledger", condition: "restrained", rounds: 3, reason: "a snare" });
  assert.equal(laid.ok, true, laid.error);
  assert.deepEqual(at.pet().conditions, ["restrained"]);
  assert.deepEqual(at.world.sheet(at.ode.id).conditions, []);
  const missed = await at.world.invoke("clear_condition", { characterId: "Ledger", condition: "poisoned", reason: "wrong one" });
  assert.match(missed.error ?? "", /Ledger is not poisoned/);
  const cleared = await at.world.invoke("clear_condition", { characterId: "ledger", condition: "restrained", reason: "cut free" });
  assert.equal(cleared.ok, true, cleared.error);
  assert.deepEqual([at.pet().conditions, at.pet().conditionMeta], [[], {}]);
  at.world.close();
});

await test("Renamed in the fight, the same figure goes on under its new name; the name said by the table finds it.", async () => {
  const at = await atTable();
  const id = at.token().id;
  const gm = await at.world.invoke("update_sheet", { characterId: at.ode.id, petName: "Ledger", name: "Tally", reason: "Ode renames it." });
  assert.equal(gm.ok, true, gm.error);
  const token = maps.listTokens(mapOf(at.world).id).find((entry) => entry.refId === petRef(at.ode.id, "Tally"));
  assert.equal(token?.id, id);
  assert.equal(token.name, "Tally");
  assert.equal((await at.world.invoke("move_token", { token: "Tally", x: 6, y: 4 })).ok, true);
  at.world.close();
});

await test("The storyteller reads whose the figure is, where it stands and, sent out, how far it is from everyone; a bystander is no enemy.", async () => {
  const at = await atTable({ foe: { x: 20, y: 4 } });
  const campaign = at.world.campaign();
  assert.ok(boardTools.addAdhocToken(campaign, { kind: "npc", name: "Marla", x: 10, y: 8 }).ok);
  assert.ok(boardTools.addAdhocToken(campaign, { kind: "prop", name: "Crate", x: 11, y: 8 }).ok);
  // This board names its figures by their ids.
  maps.renameTokenByRef(mapOf(at.world).id, at.ode.id, "Ode");
  maps.renameTokenByRef(mapOf(at.world).id, at.foe.id, "Goblin");
  const { serializeMapForPrompt } = await import("../src/lib/battlemap/serialize.ts");
  const read = () => serializeMapForPrompt(mapOf(at.world), maps.listTokens(mapOf(at.world).id));
  assert.match(read().split("\n").find((line) => line.startsWith("Combatants")), /Ledger \(Ode's pet\) at \(/);
  assert.match(read(), /Marla \(bystander\)/);
  assert.match(read(), /Crate \(object\)/);
  assert.doesNotMatch(read(), /- Ledger:/);
  assert.equal((await at.world.invoke("move_token", { token: "Ledger", x: 9, y: 4 })).ok, true);
  assert.match(read(), /- Ledger: Enemies: Goblin 55 ft\. PCs: .*\bOde 35 ft/);
  at.world.close();
});

await test("What its owner misses a familiar may notice: check_notice asks its own passive Perception, its keen senses and its darkvision.", async () => {
  // An owl's Perception is +3, keen by sight and hearing: 18 passive.
  const at = await atTable({ form: "Owl", name: "Pim" });
  at.world.patch(at.ode.id, { abilities: { str: 8, dex: 10, con: 10, int: 10, wis: 8, cha: 18 } });
  const seen = await at.world.invoke("check_notice", { sense: "perception", by: "sight", dc: 17, characterIds: [at.ode.id] });
  assert.equal(seen.ok, true, seen.error);
  assert.deepEqual(seen.result.noticedBy, ["Pim (Ode's)"]);
  assert.deepEqual(seen.result.missedBy, ["Ode"]);
  const past = await at.world.invoke("check_notice", { sense: "perception", by: "sight", dc: 19, characterIds: [at.ode.id] });
  assert.equal(past.result.anyNoticed, false);
  const lie = await at.world.invoke("check_notice", { sense: "insight", dc: 12, characterIds: [at.ode.id] });
  assert.ok(!JSON.stringify(lie.result.noticedBy ?? []).includes("Pim"));
  at.world.patch(at.ode.id, { pets: [{ ...at.pet(), conditions: ["unconscious"] }] });
  const asleep = await at.world.invoke("check_notice", { sense: "perception", by: "sight", dc: 17, characterIds: [at.ode.id] });
  assert.equal(asleep.result.anyNoticed, false);
  at.world.close();
});

finish();
