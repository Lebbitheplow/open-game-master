// Follow the actual cast and attack tools through the event bus, with a
// separate subscription for each seat. The board gets only the seat's result.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { caster, FIGHTER } from "./lib/enforce-spell-kit.mjs";
import { castOnOwnTurn, fightDummies, layMap } from "./lib/enforce-spells.mjs";

const { subscribe, listEventsSince } = await import("../src/lib/events.ts");
const { getTokenByRef, moveToken, setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { boardFx } = await import("../src/lib/addons/board-bridge.ts");
const { tableFx } = await import("../src/lib/battlemap/tv-projection.ts");
const { planAttackFx } = await import("../src/lib/battlemap/fx-plan.ts");
const { publishFx } = await import("../src/lib/dm/fx.ts");
const { test, finish } = suite("test-enforce-direct-fx");

function listen(world, userId) {
  const effects = [];
  const off = subscribe(world.campaignId, (chunk) => {
    if (chunk.startsWith("event: fx\n")) effects.push(JSON.parse(chunk.split("\ndata: ")[1]));
  }, userId);
  return { effects, off };
}

async function fight(check, options = {}) {
  const world = await openWorld({ gameSettings: { dmMode: "human" } });
  const mage = world.addHero({
    ...caster("wizard", "int", ["Magic Missile"], ["Fire Bolt"], 9),
    user: world.addUser("caster"),
  });
  const guest = world.addHero({ ...(options.guest ?? FIGHTER), user: world.addUser("guest") });
  const [enemy, other] = await fightDummies(world, 2, { heroFaces: { [mage.id]: 20 }, stats: options.stats });
  castOnOwnTurn(world);
  const map = await layMap(world, Array(8).fill("..........#.........."), {
    [mage.id]: { x: 2, y: 3 },
    [guest.id]: { x: options.guestX ?? 3, y: 2 },
    [enemy.id]: { x: 6, y: 3 },
    [other.id]: { x: 7, y: 4 },
  });
  const token = (actor) => getTokenByRef(map.id, actor.id);
  if (options.hideCaster) setTokenHidden(token(mage).id, true);
  if (options.hideTarget) setTokenHidden(token(enemy).id, true);
  const gm = listen(world, world.owner.id);
  const owner = listen(world, mage.userId);
  const player = listen(world, guest.userId);
  const anonymous = listen(world);
  const streams = new AbortController();
  try {
    await check({ world, mage, guest, enemy, other, token, streams, gm: gm.effects, owner: owner.effects, player: player.effects, anonymous: anonymous.effects });
    assert.equal(anonymous.effects.some((effect) => effect.spell), false);
    assert.equal(listEventsSince(world.campaignId, 0).some((event) => event.type === "fx"), false);
    const rejoined = listen(world, guest.userId);
    rejoined.off();
    assert.deepEqual(rejoined.effects, []);
  } finally {
    streams.abort();
    for (const seat of [gm, owner, player, anonymous]) seat.off();
    world.close();
  }
}

function only(events, kind) {
  const matches = events.filter((fx) => fx.kind === kind);
  assert.equal(matches.length, 1);
  const [fx] = matches;
  assert.equal(fx.seen, undefined);
  return fx;
}

await test("Magic Missile carries the cast name once, with the original viewer-specific amounts", () =>
  fight(async ({ world, mage, enemy, token, gm, owner, player }) => {
    world.dice(3, 3, 3);
    const cast = await world.invoke("cast_at_enemy", { characterId: mage.id, targetEnemyId: enemy.id, spell: "Magic Missile", level: 1 });
    assert.equal(cast.ok, true, cast.error);
    const fx = only(gm, "spell");
    assert.equal(fx.spell, "Magic Missile");
    assert.equal(fx.amount, enemy.currentHp - world.enemies().find((e) => e.id === enemy.id).currentHp);
    assert.equal(fx.fromTokenId, token(mage).id);
    assert.equal(fx.toTokenId, token(enemy).id);
    for (const seat of [owner, player]) {
      const view = only(seat, "spell");
      assert.equal(view.id, fx.id);
      assert.equal(view.amount, undefined);
      assert.equal(view.tableHides, undefined);
      assert.equal(boardFx([view])[0].spell, "Magic Missile");
      assert.equal(boardFx([view])[0].sting, undefined);
    }
  }));

for (const [die, outcome] of [[19, "hit"], [2, "miss"], [20, "crit"]]) {
  await test(`Fire Bolt keeps the spell on its one attack event on a ${outcome}`, () =>
    fight(async ({ world, mage, enemy, gm, player }) => {
      world.dice(die, 4, 5, 6, 7);
      const cast = await world.invoke("pc_attack", { characterId: mage.id, targetEnemyId: enemy.id, spell: "Fire Bolt" });
      assert.equal(cast.ok, true, cast.error);
      const fx = only(gm, "attack");
      assert.equal(fx.outcome, outcome);
      assert.equal(fx.spell, "Fire Bolt");
      assert.equal(only(player, "attack").spell, fx.spell);
      assert.equal(only(player, "attack").amount, undefined);
      if (outcome === "miss") assert.equal(fx.amount, undefined);
      assert.equal(gm.some((event) => event.kind === "spell"), false);
    }));
}

await test("two casters on the same board keep their own resolved names and targets", () =>
  fight(async ({ world, mage, guest, enemy, other, token, player }) => {
    world.dice(19, 3, 4);
    const attack = await world.invoke("pc_attack", { characterId: mage.id, targetEnemyId: enemy.id, spell: "fire bolt" });
    assert.equal(attack.ok, true, attack.error);
    world.dice(2, 2, 2);
    const cast = await world.invoke("cast_at_enemy", { characterId: guest.id, targetEnemyId: other.id, spell: "Magic Missile" });
    assert.equal(cast.ok, true, cast.error);
    const effects = player.filter((fx) => fx.kind === "attack" || fx.kind === "spell");
    assert.deepEqual(effects.map((fx) => [fx.spell, fx.fromTokenId, fx.toTokenId]), [
      ["Fire Bolt", token(mage).id, token(enemy).id],
      ["Magic Missile", token(guest).id, token(other).id],
    ]);
  }, { guest: caster("wizard", "int", ["Magic Missile"]) }));

// The route reads real session cookies through the test headers shim. Abort
// closes the stream after the action so its buffered events can be inspected.
async function stream(world, user, signal) {
  world.signIn(user);
  const { GET } = await world.route("campaigns/[campaignId]/events");
  const response = await GET(new Request("about:blank?lastSeq=0", { signal }), {
    params: Promise.resolve({ campaignId: world.campaignId }),
  });
  assert.equal(response.status, 200);
  return async () => {
    const text = await response.text();
    return text.split("\n\n").filter((chunk) => chunk.startsWith("event: fx\n"))
      .map((chunk) => JSON.parse(chunk.split("\ndata: ")[1]));
  };
}

await test("signed streams receive one event per resolved target, even on a kill, with no replay", () =>
  fight(async ({ world, mage, guest, enemy, other, token, streams }) => {
    const host = await stream(world, world.owner, streams.signal);
    const player = await stream(world, { id: guest.userId }, streams.signal);
    const ids = [token(enemy).id, token(other).id];
    world.dice(3, 3, 3);
    const cast = await world.invoke("cast_at_enemy", {
      characterId: mage.id, spell: "Magic Missile", level: 1,
      targets: [{ targetEnemyId: enemy.id, darts: 2 }, { targetEnemyId: other.id, darts: 1 }],
    });
    streams.abort();
    const gmEvents = (await host()).filter((fx) => fx.kind === "spell");
    const playerEvents = (await player()).filter((fx) => fx.kind === "spell");
    assert.equal(cast.ok, true, cast.error);
    assert.deepEqual(gmEvents.map((fx) => fx.toTokenId), ids);
    assert.deepEqual(playerEvents.map((fx) => fx.id), gmEvents.map((fx) => fx.id));
    assert.equal(new Set(gmEvents.map((fx) => fx.id)).size, 2);
    assert.ok(gmEvents.every((fx) => fx.spell === "Magic Missile" && fx.amount > 0));
    assert.ok(playerEvents.every((fx) => fx.spell === "Magic Missile" && fx.amount === undefined));
    const reconnect = new AbortController();
    const rejoin = await stream(world, { id: guest.userId }, reconnect.signal);
    reconnect.abort();
    assert.deepEqual(await rejoin(), []);
  }, { stats: { maxHp: 6 } }));

await test("the same fire damage, private attacks and ordinary healing cannot acquire a spell name", () =>
  fight(async ({ world, mage, enemy, guest, token, gm, player }) => {
    const attack = { from: { x: 2, y: 3 }, to: { x: 6, y: 3 }, fromTokenId: token(mage).id, toTokenId: token(enemy).id, hit: true, crit: false, ranged: true, damageType: "fire", damage: 6 };
    publishFx(world.campaignId, planAttackFx(attack));
    publishFx(world.campaignId, planAttackFx({ ...attack, visibility: "blind" }));
    publishFx(world.campaignId, planAttackFx({ ...attack, visibility: "dm" }));
    world.patch(guest.id, { currentHp: 1 });
    const healed = await world.invoke("heal", { characterId: guest.id, amount: 4, reason: "first aid" });
    assert.equal(healed.ok, true, healed.error);
    for (const seat of [gm, player]) {
      assert.equal(only(seat, "attack").spell, undefined);
      assert.equal(only(seat, "heal").spell, undefined);
    }
  }));

for (const options of [{ hideCaster: true }, { hideTarget: true }, { guestX: 18 }]) {
  await test(`withheld endpoints stay off the guest's stream (${Object.keys(options)[0]})`, () =>
    fight(async ({ world, mage, enemy, gm, player }) => {
      world.dice(2, 2, 2);
      const cast = await world.invoke("cast_at_enemy", { characterId: mage.id, targetEnemyId: enemy.id, spell: "Magic Missile", level: 1 });
      assert.equal(cast.ok, true, cast.error);
      assert.equal(player.some((event) => event.kind === "spell"), false);
      if (options.hideCaster) {
        assert.equal(tableFx(gm).some((event) => event.kind === "spell"), false);
        assert.equal(boardFx(gm).some((event) => event.tableHides !== undefined), false);
      }
      if (options.guestX) assert.equal(only(gm, "spell").spell, "Magic Missile");
    }, options));
}

// A walk is committed before its reactions are resolved. The swing belongs
// on the last square inside the enemy's reach, even if the walker survives.
async function leaveReach(world, mage, token, faces) {
  moveToken(token(mage).id, 5, 3, 0);
  world.signIn({ id: mage.userId });
  world.dice(...faces);
  const { POST } = await world.route("campaigns/[campaignId]/battle-map/move");
  const response = await POST(new Request("about:blank", {
    method: "POST", body: JSON.stringify({ x: 4, y: 3 }),
  }), { params: Promise.resolve({ campaignId: world.campaignId }) });
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.opportunityAttacks?.length, 1);
}

await test("leaving reach shows the one blow on the step it struck, without spending the walker's turn", () =>
  fight(async ({ world, mage, guest, enemy, token, streams, anonymous }) => {
    const host = await stream(world, world.owner, streams.signal);
    const walker = await stream(world, { id: mage.userId }, streams.signal);
    const guestView = await stream(world, { id: guest.userId }, streams.signal);
    const before = world.encounter();
    const hp = world.sheet(mage.id).currentHp;
    await leaveReach(world, mage, token, [18, 6]);
    streams.abort();
    assert.equal(world.sheet(mage.id).currentHp, hp - 8);
    assert.equal(token(mage).x, 4);
    assert.equal(token(mage).movedThisRound, 1);
    assert.equal(world.encounter().turnIndex, before.turnIndex);
    assert.deepEqual(world.encounter().reactionsUsed, [enemy.id]);
    assert.equal(anonymous.some((fx) => fx.kind === "attack"), false);
    const blow = only(await host(), "attack");
    for (const feed of [walker, guestView]) {
      const view = only(await feed(), "attack");
      assert.equal(view.id, blow.id);
      assert.equal(view.amount, 8);
    }
    assert.equal(blow.fromTokenId, token(enemy).id);
    assert.equal(blow.toTokenId, token(mage).id);
    assert.deepEqual(blow.from, { x: 6, y: 3 });
    assert.deepEqual(blow.to, { x: 5, y: 3 });
    assert.equal(blow.outcome, "hit");
    assert.equal(blow.amount, 8);
    assert.equal(blow.spell, undefined);
  }));

await test("an opportunity attack that drops the walker stops and shows it where the reach ends", () =>
  fight(async ({ world, mage, token, gm, owner, player }) => {
    world.patch(mage.id, { currentHp: 4 });
    await leaveReach(world, mage, token, [20, 6, 6]);
    assert.equal(world.sheet(mage.id).currentHp, 0);
    assert.equal(token(mage).x, 5);
    for (const seat of [gm, owner, player]) {
      const fx = only(seat, "attack");
      assert.equal(fx.outcome, "crit");
      assert.equal(fx.amount, 14);
      assert.deepEqual(fx.to, { x: 5, y: 3 });
    }
  }));

await test("an opportunity miss has no damage and gives nothing away behind a wall", () =>
  fight(async ({ world, mage, token, gm, owner, player }) => {
    const hp = world.sheet(mage.id).currentHp;
    await leaveReach(world, mage, token, [2]);
    assert.equal(world.sheet(mage.id).currentHp, hp);
    for (const seat of [gm, owner]) {
      const fx = only(seat, "attack");
      assert.equal(fx.outcome, "miss");
      assert.equal(fx.amount, undefined);
    }
    assert.equal(player.some((fx) => fx.kind === "attack"), false);
  }, { guestX: 18 }));

await test("a GM-hidden reactor stays off player streams and the table display", () =>
  fight(async ({ world, mage, token, gm, owner, player }) => {
    await leaveReach(world, mage, token, [18, 6]);
    for (const seat of [owner, player]) assert.equal(seat.some((fx) => fx.kind === "attack"), false);
    assert.deepEqual(tableFx([only(gm, "attack")]), []);
  }, { hideTarget: true }));

finish();
