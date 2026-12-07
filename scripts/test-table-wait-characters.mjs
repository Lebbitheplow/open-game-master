// Issue 1185: under "All active" (gameSettings.multiCharacter) every
// character a player fields is a seat of its own. Wait for the table counted
// players, so a player running two heroes was answered for both by a post as
// one, and the GM's turn fired as soon as anyone else posted: the second hero
// was skipped. A spotlight on several of one player's heroes came down the
// same way, and an agent linked to one hero stopped being asked once its
// player posted as another. Each is held to the character here, through the
// real routes.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, settleQueue } from "./lib/enforce-narrator.mjs";

process.env.ODM_PLAYER_WEBHOOK_ORIGINS = "https://receiver.example";

const { test, finish } = suite("test-table-wait-characters");
const { subscribe } = await import("../src/lib/events.ts");
const { allocateSeq, getFloor, setFloor, setMemberActiveCharacter } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { currentTableWait, passTable, tableWaitTurnStarted } = await import("../src/lib/dm/table-wait.ts");
const { decideTableWait } = await import("../src/lib/dm/table-wait-logic.ts");
const { answeredSpotlight, spotlightOn, spotlightWaiting } = await import("../src/lib/dm/spotlight-logic.ts");
const { createConnectionGrant } = await import("../src/lib/agents/grants.ts");
const { createPlayerWebhook, playerWebhookState } = await import("../src/lib/agents/webhooks.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { setSheetBorrower } = await import("../src/lib/db/sheets.ts");

async function call(world, user, name, body) {
  const route = await world.route(name);
  world.signIn(user);
  const response = await route.POST(
    new Request("http://test/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  return { status: response.status, json: await response.json().catch(() => ({})) };
}

const act = (world, user, characterId, content) =>
  call(world, user, "campaigns/[campaignId]/actions", { content, kind: "do", characterId });
const pass = (world, user, body) => call(world, user, "campaigns/[campaignId]/pass", body);
// Each table's scripted model, closed at the end so the suite can exit.
const models = [];
async function model(world) {
  const made = await fakeModel();
  made.pointAt(world);
  models.push(made);
}
const dmLines = (world) => listRecentMessages(world.campaignId, 200).filter((message) => message.authorType === "dm").length;

// The issue's table: Arden's player runs one hero, the other runs Kalanis and
// Brin on one account. Both are at the table with a tab open.
async function table(multiCharacter = "all_active") {
  const world = await openWorld({ gameSettings: { multiCharacter, waitForTable: true, waitForTableSeconds: 120 } });
  await model(world);
  const arden = world.addHero({ name: "Arden" });
  const kalanis = world.addHero({ name: "Kalanis" });
  const bee = { id: kalanis.userId };
  const brin = world.addHero({ name: "Brin", user: bee });
  const leaves = [world.owner.id, bee.id].map((userId) => subscribe(world.campaignId, () => {}, userId));
  const narrate = () => {
    tableWaitTurnStarted(world.campaignId, allocateSeq(world.campaignId));
    insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "dm", content: "The corridor forks ahead." });
  };
  narrate();
  return { world, arden, kalanis, brin, bee, narrate, leave: () => leaves.forEach((leave) => leave()) };
}

await test("a post as one of a player's two heroes does not answer for the other: the GM waits for Brin", async () => {
  const { world, kalanis, bee, leave } = await table();
  try {
    const before = dmLines(world);
    assert.equal((await act(world, bee, kalanis.id, "Kalanis checks the left passage.")).status, 202);
    assert.equal((await act(world, world.owner, undefined, "Arden lights a torch.")).status, 202);
    await settleQueue(world.campaignId);
    assert.equal(dmLines(world), before, "the GM answered before Brin acted");
    const view = currentTableWait(world.campaignId);
    assert.deepEqual(view.waitingOn.map((seat) => seat.name), ["Brin"], "the waiting line names the hero still owed");
    assert.deepEqual(view.answered.map((seat) => seat.name).sort(), ["Arden", "Kalanis"]);
  } finally {
    leave();
  }
});

await test("Brin's own post is the last answer, and the one turn answers all three", async () => {
  const { world, kalanis, brin, bee, leave } = await table();
  try {
    const before = dmLines(world);
    await act(world, bee, kalanis.id, "Kalanis checks the left passage.");
    await act(world, world.owner, undefined, "Arden lights a torch.");
    assert.equal((await act(world, bee, brin.id, "Brin listens at the right passage.")).status, 202);
    await settleQueue(world.campaignId);
    assert.equal(dmLines(world), before + 1, "one turn answers the gathered beat");
  } finally {
    leave();
  }
});

await test("Pass with no character passes for every hero of the player's still owed; with one, for that hero alone", async () => {
  const { world, kalanis, brin, bee, narrate, leave } = await table();
  try {
    await act(world, world.owner, undefined, "Arden lights a torch.");
    assert.deepEqual(currentTableWait(world.campaignId).waitingOn.map((seat) => seat.name), ["Kalanis", "Brin"]);
    // A hero that is not the player's is refused, by its own reason.
    const stranger = await pass(world, bee, { characterId: "no-such-hero" });
    assert.equal(stranger.status, 400, JSON.stringify(stranger.json));
    assert.match(stranger.json.error, /not one of your characters/);
    const one = await pass(world, bee, { characterId: kalanis.id });
    assert.equal(one.status, 200, JSON.stringify(one.json));
    assert.equal(one.json.woke, false, "Brin is still owed");
    assert.deepEqual(currentTableWait(world.campaignId).waitingOn.map((seat) => seat.name), ["Brin"]);
    const again = await pass(world, bee, { characterId: kalanis.id });
    assert.equal(again.status, 409);
    assert.match(again.json.error, /Kalanis has already answered/);
    const rest = await pass(world, bee);
    assert.equal(rest.status, 200, JSON.stringify(rest.json));
    assert.equal(rest.json.woke, true, "the last hero passing fires the held turn");
    await settleQueue(world.campaignId);

    // A fresh beat: one press of Pass with no character covers both heroes.
    narrate();
    await act(world, world.owner, undefined, "Arden takes the left fork.");
    const both = await pass(world, bee);
    assert.equal(both.json.woke, true);
    const payload = JSON.parse(getDatabase().prepare(`SELECT payload_json FROM campaign_events WHERE campaign_id = ? AND type = 'table_pass' ORDER BY seq DESC LIMIT 1`).get(world.campaignId).payload_json);
    assert.deepEqual(payload.characterIds.sort(), [kalanis.id, brin.id].sort(), "the pass names the heroes it was for");
    await settleQueue(world.campaignId);
    // A body the route cannot read is refused, not taken as a pass.
    narrate();
    const route = await world.route("campaigns/[campaignId]/pass");
    world.signIn(bee);
    const bad = await route.POST(new Request("http://test/", { method: "POST", body: "{not json" }), { params: Promise.resolve({ campaignId: world.campaignId }) });
    assert.equal(bad.status, 400);
  } finally {
    leave();
  }
});

await test("one person fielding a whole party is still answered as they post", async () => {
  const world = await openWorld({ gameSettings: { multiCharacter: "all_active", waitForTable: true, waitForTableSeconds: 120 } });
  await model(world);
  const first = world.addHero({ name: "Arden" });
  world.addHero({ name: "Brin", user: world.owner });
  const leave = subscribe(world.campaignId, () => {}, world.owner.id);
  try {
    insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "dm", content: "The corridor forks ahead." });
    assert.equal(currentTableWait(world.campaignId), null, "no wait banner at a solo table");
    const before = dmLines(world);
    await act(world, world.owner, first.id, "Arden takes the left fork.");
    await settleQueue(world.campaignId);
    assert.equal(dmLines(world), before + 1, "a solo table with two heroes is answered at once");
  } finally {
    leave();
  }
});

await test("with one hero each, the players are the seats as before", async () => {
  const { world, kalanis, bee, leave } = await table("off");
  try {
    const before = dmLines(world);
    await act(world, bee, kalanis.id, "Kalanis checks the left passage.");
    await act(world, world.owner, undefined, "Arden lights a torch.");
    await settleQueue(world.campaignId);
    assert.equal(dmLines(world), before + 1, "a player is one seat whichever hero they post as");
  } finally {
    leave();
  }
});

await test("under One active the seat is named by the hero the player is playing", async () => {
  const { world, brin, bee, leave } = await table("one_active");
  try {
    setMemberActiveCharacter(world.campaignId, bee.id, brin.id);
    assert.deepEqual(currentTableWait(world.campaignId).waitingOn.map((seat) => seat.name), ["Arden", "Brin"]);
  } finally {
    leave();
  }
});

await test("an agent linked to one hero is still asked after its player posts as the other, until that hero answers", async () => {
  const { world, kalanis, brin, bee, leave } = await table();
  try {
    const linkFor = (hero, name) => {
      setMemberActiveCharacter(world.campaignId, bee.id, hero.id);
      const grant = createConnectionGrant({ userId: bee.id, name, scopes: ["read", "play"], campaignId: world.campaignId }).grant;
      return { grant, sub: createPlayerWebhook(grant, { campaignId: world.campaignId, characterId: hero.id, url: `https://receiver.example/${name}` }) };
    };
    const forKalanis = linkFor(kalanis, "kalanis");
    const forBrin = linkFor(brin, "brin");
    const asked = (link) => playerWebhookState(link.grant, link.sub.id).opportunities.map((o) => o.type);
    assert.deepEqual(asked(forKalanis), ["response_requested"]);
    assert.deepEqual(asked(forBrin), ["response_requested"]);
    await act(world, bee, kalanis.id, "Kalanis checks the left passage.");
    assert.deepEqual(asked(forKalanis), [], "Kalanis has answered");
    assert.deepEqual(asked(forBrin), ["response_requested"], "Brin is still owed the beat");
    assert.equal(passTable(world.campaignId, bee.id, brin.id).ok, true);
    assert.deepEqual(asked(forBrin), [], "Brin's pass answers Brin's link");
    await settleQueue(world.campaignId);
  } finally {
    leave();
  }
});

await test("a spotlight on both of one player's heroes waits for each, and one on Kalanis alone is not Brin's to answer", async () => {
  const { world, kalanis, brin, bee, leave } = await table();
  try {
    const floor = (body) => call(world, world.owner, "campaigns/[campaignId]/floor", body);
    const set = await floor({ set: "spotlight", characterIds: [kalanis.id, brin.id], prompt: "The guard asks your names." });
    assert.equal(set.status, 200, JSON.stringify(set.json));
    assert.deepEqual(set.json.floor.characterIds, [kalanis.id, brin.id]);
    assert.equal((await act(world, bee, kalanis.id, "\"Kalanis.\"")).status, 202);
    const waiting = getFloor(world.campaignId);
    assert.equal(waiting.mode, "spotlight", "Brin has not answered yet");
    assert.deepEqual(waiting.respondedCharacterIds, [kalanis.id]);
    assert.deepEqual(waiting.respondedUserIds, [], "the player is answered once every hero of theirs named has");
    assert.equal((await act(world, bee, brin.id, "\"Brin.\"")).status, 202);
    assert.equal(getFloor(world.campaignId).mode, "open", "the last named hero's answer releases it");
    await settleQueue(world.campaignId);

    setFloor(world.campaignId, spotlightOn([kalanis], "Kalanis, the guard means you.", true));
    const wrong = await act(world, bee, brin.id, "Brin answers for him.");
    assert.equal(wrong.status, 409, JSON.stringify(wrong.json));
    assert.match(wrong.json.error, /waiting on Kalanis/);
    assert.equal(getFloor(world.campaignId).mode, "spotlight", "a sibling's line answered nothing");
    // Table talk stays open to anyone.
    const ooc = await call(world, bee, "campaigns/[campaignId]/actions", { content: "brb", kind: "ooc", characterId: brin.id });
    assert.equal(ooc.status, 202, JSON.stringify(ooc.json));
  } finally {
    leave();
  }
});

await test("the spotlight's own logic: per player away from All active, per hero under it, and the lead's direction answers their own heroes", () => {
  const k = { id: "k", userId: "bee" };
  const b = { id: "b", userId: "bee" };
  const a = { id: "a", userId: "ann" };
  const owner = (id) => ({ k: "bee", b: "bee", a: "ann" })[id];
  const byPlayer = spotlightOn([k, b], "", false);
  assert.equal(byPlayer.characterIds, undefined, "a table of one hero each keeps the player as the seat");
  assert.equal(spotlightWaiting(answeredSpotlight(byPlayer, "bee", "b", owner)), false);
  const byHero = spotlightOn([k, b, a], "", true);
  const once = answeredSpotlight(byHero, "bee", "k", owner);
  assert.equal(spotlightWaiting(once), true);
  assert.deepEqual(once.respondedUserIds, []);
  assert.equal(answeredSpotlight(once, "bee", "x", owner), once, "a hero it does not name answers nothing");
  const lead = answeredSpotlight(byHero, "bee", null, owner);
  assert.deepEqual(lead.respondedCharacterIds, ["k", "b"], "a direction is its player's, for each of their heroes named");
  assert.deepEqual(lead.respondedUserIds, ["bee"]);
  assert.equal(spotlightWaiting(answeredSpotlight(lead, "ann", "a", owner)), false);
});

// Audit F5: a hero somebody stands in for (issue 997) is answered for by
// that person, and the wait counted its OWNER. Posts are the poster's, so
// with the owner's tab still open the table waited on them for the whole
// clock after everyone had acted, the lent hero included; and under All
// active with the owner away the lent hero was no seat at all, so the turn
// fired before its stand-in had moved it.
async function lentTable(multiCharacter) {
  const world = await openWorld({ gameSettings: { multiCharacter, waitForTable: true, waitForTableSeconds: 120 } });
  await model(world);
  world.addHero({ name: "Arden" });
  const brin = world.addHero({ name: "Brin" });
  const cole = world.addHero({ name: "Cole" });
  const bee = { id: brin.userId };
  assert.equal(setSheetBorrower(cole.id, bee.id)?.playedBy, bee.id);
  return { world, brin, cole, bee, owner: { id: cole.userId } };
}

await test("a lent hero's seat is whoever plays them: the table does not wait on the owner once everyone has acted", async () => {
  const { world, brin, cole, bee, owner } = await lentTable("off");
  // Cole's player still has a tab open, and plays nobody.
  const leaves = [world.owner.id, bee.id, owner.id].map((userId) => subscribe(world.campaignId, () => {}, userId));
  try {
    insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "dm", content: "The corridor forks ahead." });
    assert.deepEqual(currentTableWait(world.campaignId).waitingOn.map((seat) => seat.userId).sort(), [world.owner.id, bee.id].sort(), "the owner of a lent hero is not waited on");
    const before = dmLines(world);
    assert.equal((await act(world, world.owner, undefined, "Arden lights a torch.")).status, 202);
    assert.equal((await act(world, bee, brin.id, "Brin listens at the door.")).status, 202);
    assert.equal((await act(world, bee, cole.id, "Cole keeps watch behind.")).status, 202);
    await settleQueue(world.campaignId);
    assert.equal(dmLines(world), before + 1, "the GM still waited on the absent owner");
  } finally {
    leaves.forEach((leave) => leave());
  }
});

await test("under All active a lent hero is its stand-in's seat, owed its own answer with the owner away", async () => {
  const { world, brin, cole, bee } = await lentTable("all_active");
  // Cole's player is away: only Arden's and Brin's are at the table.
  const leaves = [world.owner.id, bee.id].map((userId) => subscribe(world.campaignId, () => {}, userId));
  try {
    insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "dm", content: "The corridor forks ahead." });
    const before = dmLines(world);
    await act(world, world.owner, undefined, "Arden lights a torch.");
    await act(world, bee, brin.id, "Brin listens at the door.");
    await settleQueue(world.campaignId);
    assert.equal(dmLines(world), before, "the GM answered before the lent hero acted");
    assert.deepEqual(currentTableWait(world.campaignId).waitingOn, [{ userId: bee.id, name: "Cole", characterId: cole.id }]);
    await act(world, bee, cole.id, "Cole keeps watch behind.");
    await settleQueue(world.campaignId);
    assert.equal(dmLines(world), before + 1);
  } finally {
    leaves.forEach((leave) => leave());
  }
});

await test("the pure decision: seats by character, people by person", () => {
  const T0 = 1_000_000;
  const A = { userId: "a", name: "Arden", characterId: "ca" };
  const K = { userId: "b", name: "Kalanis", characterId: "ck" };
  const B = { userId: "b", name: "Brin", characterId: "cb" };
  const base = { present: [A, K, B], posts: [], passes: [], openedAt: T0, seconds: 120, now: T0, perCharacter: true };
  const held = decideTableWait({ ...base, posts: [{ ...K, at: T0 }, { ...A, at: T0 + 1 }] });
  assert.equal(held.fire, false);
  assert.deepEqual(held.view.waitingOn, [B]);
  assert.equal(decideTableWait({ ...base, posts: [{ ...K, at: T0 }, { ...A, at: T0 + 1 }, { ...B, at: T0 + 2 }] }).fire, true);
  // A pass naming no character (an older one) is its player's, for each hero.
  assert.equal(decideTableWait({ ...base, posts: [{ ...A, at: T0 }], passes: [{ userId: "b", name: "Kalanis", at: T0 + 1 }] }).fire, true);
  // One person with two heroes is one person: no table to gather, and their
  // first post is answered at once.
  assert.equal(decideTableWait({ ...base, present: [K, B] }).gathering, false);
  assert.equal(decideTableWait({ ...base, present: [K, B], posts: [{ ...K, at: T0 }] }).fire, true);
  // Away from All active a post as either hero answers the player.
  const byPlayer = { ...base, perCharacter: false, present: [{ userId: "a", name: "Arden" }, { userId: "b", name: "Kalanis" }] };
  assert.equal(decideTableWait({ ...byPlayer, posts: [{ ...B, at: T0 }, { ...A, at: T0 + 1 }] }).fire, true);
});

models.forEach((made) => made.close());
finish();
