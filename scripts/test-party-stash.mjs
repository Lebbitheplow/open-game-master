// Issue #1593: the party stash a player opens themselves. Driven through the
// real route and the real engine (enforce-world.mjs): things and coins move
// both ways in one press, leaving one line at the table, one history entry
// and no storyteller turn; a player moves them for the characters they play
// and nobody else's, never mid-fight, on a break, from elsewhere or at 0 HP;
// a stand-in takes for a lent hero and gives nothing of theirs away; the GM
// seat moves them for anyone. And what ends while a thing is put away (an
// infusion, a pact weapon, a bead, a scroll) ends in the shared pack too.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-party-stash");

const { emptyParty } = await import("../src/lib/dm/party-logic.ts");
const { getParty, setParty } = await import("../src/lib/db/party.ts");
const { listAllMessages } = await import("../src/lib/db/messages.ts");
const { listRecentAudit } = await import("../src/lib/db/sheet-audit.ts");
const { getLatestAiTurnId } = await import("../src/lib/db/dm-turns.ts");
const { listEventsSince } = await import("../src/lib/events.ts");
const { setDmMode, setHumanDm } = await import("../src/lib/db/campaigns.ts");
const { lendCharacter } = await import("../src/lib/dm/lend-character.ts");
const { pauseTable, resumeTable } = await import("../src/lib/dm/table-break.ts");
const { settleInfusions } = await import("../src/lib/dm/infuse-item.ts");
const { fadeBeads } = await import("../src/lib/dm/ar-ws-bead-store.ts");
const { conjuredMark, vanishStrays } = await import("../src/lib/dm/mt-srd-pact.ts");
const { describeAuditEntry } = await import("../src/app/campaigns/[campaignId]/event-log-logic.ts");

async function table() {
  const world = await openWorld({ campaign: { maxPlayers: 8 } });
  const ilse = world.addHero({ name: "Ilse" });
  const kara = world.addHero({ name: "Kara" });
  const bren = world.addHero({ name: "Bren" });
  setParty(world.campaignId, emptyParty());
  world.patch(kara.id, { equipment: [{ name: "Rope", qty: 3 }, { name: "Lantern", qty: 1 }], gold: 10, copper: 0 });
  world.patch(bren.id, { equipment: [], gold: 0, copper: 0 });
  const { POST } = await world.route("campaigns/[campaignId]/party/stash");
  const move = async (userId, body) => {
    world.signIn({ id: userId, username: "someone" });
    const response = await POST(
      new Request("http://test/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    return { status: response.status, ...(await response.json()) };
  };
  const party = () => getParty(world.campaignId);
  const pack = (id) => world.sheet(id).equipment.map((item) => [item.name, item.qty]);
  return { world, ilse, kara, bren, move, party, pack };
}

await test("a player puts things and coin away and takes others, in one press and one line, with no storyteller turn", async () => {
  const { world, kara, bren, move, party, pack } = await table();
  const before = listAllMessages(world.campaignId).length;
  const since = Math.max(0, ...listEventsSince(world.campaignId, 0, 5000).map((event) => event.seq));
  const put = await move(kara.userId, { put: [{ name: "Rope", qty: 2, row: 0 }, { name: "Lantern", qty: 1, row: 1 }], putCp: 250 });
  assert.equal(put.status, 200, put.error);
  assert.deepEqual(pack(kara.id), [["Rope", 1]]);
  assert.deepEqual(party().inventory.map((item) => [item.name, item.qty]), [["Rope", 2], ["Lantern", 1]]);
  assert.equal(party().copper, 250);
  assert.deepEqual([world.sheet(kara.id).gold, world.sheet(kara.id).copper], [7, 50]);
  const lines = listAllMessages(world.campaignId).slice(before);
  assert.deepEqual(lines.map((line) => line.content), ["Kara puts Rope x2, Lantern, 2 gp 5 sp in the party stash."]);
  assert.equal(getLatestAiTurnId(world.campaignId), null, "nothing woke the storyteller");
  const told = new Set(listEventsSince(world.campaignId, since, 5000).map((event) => event.type));
  for (const type of ["party_updated", "sheet_updated", "sheet_audit", "message_added"]) assert.ok(told.has(type), `${type} was sent`);

  const took = await move(bren.userId, { take: [{ name: "Lantern", qty: 1, row: 1 }], takeCp: 100 });
  assert.equal(took.status, 200, took.error);
  assert.deepEqual(pack(bren.id), [["Lantern", 1]]);
  assert.equal(world.sheet(bren.id).gold, 1);
  assert.equal(party().copper, 150);
});

await test("the change log keeps each move, and offers no undo that would copy the item", async () => {
  const { world, kara, move } = await table();
  await move(kara.userId, { put: [{ name: "Rope", qty: 2 }], putCp: 100 });
  const entry = listRecentAudit(world.campaignId).find((row) => row.kind === "party_stash");
  assert.equal(entry.actor, "player");
  assert.equal(entry.characterId, kara.id);
  assert.equal(entry.undoable, false);
  assert.deepEqual(entry.patchKeys.sort(), ["copper", "equipment", "gold"], "a later undo of the pack is warned about it");
  assert.equal(describeAuditEntry(entry, "Kara"), "Kara puts Rope x2, 1 gp in the party stash");
});

await test("nothing moves when one part of it cannot, and the player is told which", async () => {
  const { world, kara, move, party, pack } = await table();
  const short = await move(kara.userId, { put: [{ name: "Rope", qty: 1 }], putCp: 1001 });
  assert.equal(short.status, 409);
  assert.equal(short.error, "Kara only has 10 gp.");
  assert.match((await move(kara.userId, { put: [{ name: "Rope", qty: 9 }] })).error, /no longer carries that much of Rope/);
  assert.match((await move(kara.userId, { take: [{ name: "Crown", qty: 1 }] })).error, /no longer holds that much of Crown/);
  assert.equal((await move(kara.userId, {})).status, 400);
  assert.equal((await move(kara.userId, { putCp: -5 })).status, 400);
  assert.deepEqual(pack(kara.id), [["Rope", 3], ["Lantern", 1]]);
  assert.deepEqual(party(), emptyParty());
  // More than Strength carries stays in the pack.
  setParty(world.campaignId, { ...emptyParty(), inventory: [{ name: "Anvil", qty: 9, weight: 100 }] });
  assert.equal((await move(kara.userId, { take: [{ name: "Anvil", qty: 9 }] })).error, "Kara cannot carry that much.");
  assert.equal(party().inventory[0].qty, 9);
});

await test("a refusal is read in the player's language", async () => {
  const { world, kara } = await table();
  const { POST } = await world.route("campaigns/[campaignId]/party/stash");
  world.signIn({ id: kara.userId, username: "k" });
  const response = await POST(
    new Request("http://test/", { method: "POST", headers: { "Content-Type": "application/json", "X-Odm-Locale": "fr" }, body: JSON.stringify({ putCp: 5000 }) }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  assert.equal((await response.json()).error, "Kara n’a que 10 po.");
});

await test("a player moves things for the characters they play, and nobody else's", async () => {
  const { world, kara, bren, ilse, move, pack } = await table();
  assert.equal((await move(bren.userId, { characterId: kara.id, put: [{ name: "Rope", qty: 1 }] })).status, 404);
  // The lead of a table the AI runs is a player here like the others.
  assert.equal((await move(ilse.userId, { characterId: kara.id, put: [{ name: "Rope", qty: 1 }] })).status, 404);
  const stranger = world.addUser("stranger");
  assert.equal((await move(stranger.id, { put: [{ name: "Rope", qty: 1 }] })).status, 404);
  assert.deepEqual(pack(kara.id), [["Rope", 3], ["Lantern", 1]]);
});

await test("someone playing a lent hero takes from the stash for them and puts none of their gear in", async () => {
  const { world, kara, bren, move, party } = await table();
  setParty(world.campaignId, { ...emptyParty(), inventory: [{ name: "Torch", qty: 2 }], copper: 500 });
  lendCharacter(world.campaign(), kara.id, bren.userId);
  assert.match((await move(bren.userId, { characterId: kara.id, put: [{ name: "Rope", qty: 1 }] })).error, /own player keeps their gear/);
  assert.match((await move(bren.userId, { characterId: kara.id, putCp: 100 })).error, /own player keeps their gear/);
  assert.equal((await move(bren.userId, { characterId: kara.id, take: [{ name: "Torch", qty: 1 }], takeCp: 100 })).status, 200);
  assert.equal(world.sheet(kara.id).gold, 11);
  assert.equal(party().inventory[0].qty, 1);
});

await test("nothing moves on a break, from elsewhere, at 0 hit points or in a fight", async () => {
  const { world, kara, move, party } = await table();
  const put = { put: [{ name: "Rope", qty: 1 }] };
  pauseTable(world.campaignId, { id: kara.userId, username: "k" });
  assert.equal((await move(kara.userId, put)).status, 409);
  resumeTable(world.campaignId, { id: kara.userId, username: "k" });
  setParty(world.campaignId, { ...emptyParty(), away: [{ ids: [kara.id], place: "The Docks", since: 0, clock: 0 }] });
  assert.match((await move(kara.userId, put)).error, /away from the party/);
  setParty(world.campaignId, emptyParty());
  const hp = world.sheet(kara.id).currentHp;
  world.patch(kara.id, { currentHp: 0 });
  assert.match((await move(kara.userId, put)).error, /cannot reach the stash/);
  world.patch(kara.id, { currentHp: hp, deathSaves: null });
  await world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 1 }], summary: "A goblin" });
  assert.match((await move(kara.userId, put)).error, /while a fight is on/);
  assert.deepEqual(party().inventory, []);
});

await test("the GM seat moves things for any character, a fight or not", async () => {
  const { world, kara, bren, ilse, move, party } = await table();
  setDmMode(world.campaignId, "human", ilse.userId);
  setHumanDm(world.campaignId, ilse.userId);
  await world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 1 }], summary: "A goblin" });
  const put = await move(ilse.userId, { characterId: kara.id, put: [{ name: "Rope", qty: 1 }], putCp: 100 });
  assert.equal(put.status, 200, put.error);
  assert.equal((await move(ilse.userId, { characterId: bren.id, takeCp: 100 })).status, 200);
  assert.equal(party().inventory[0].qty, 1);
  assert.equal(listRecentAudit(world.campaignId).find((row) => row.kind === "party_stash").actor, "dm");
});

await test("the storyteller's own stow keeps a wand's charges and a cursed axe in hand", async () => {
  const { world, kara, party } = await table();
  world.patch(kara.id, { equipment: [{ name: "Wand of Webs", qty: 1, charges: 2 }, { name: "Berserker Axe", qty: 1, attuned: true }] });
  const stow = (item) => world.invoke("party_stash", { do: "stow", characterId: kara.id, item });
  assert.equal((await stow("Wand of Webs")).ok, true);
  assert.equal(party().inventory[0].charges, 2);
  assert.match((await stow("Berserker Axe")).error, /cursed/);
  assert.equal((await world.invoke("party_stash", { do: "take", characterId: kara.id, item: "Wand of Webs" })).ok, true);
  assert.equal(world.sheet(kara.id).equipment.find((item) => item.name === "Wand of Webs").charges, 2);
});

await test("what ends while it is put away ends in the shared pack", async () => {
  const { world, kara, party } = await table();
  const infusion = { name: "Enhanced Weapon", by: "nobody-now", byName: "Zed", level: 2, at: 0 };
  setParty(world.campaignId, {
    ...emptyParty(),
    inventory: [
      { name: "Longsword", qty: 1, infusion },
      { name: "Pact Glaive", qty: 1, pact: conjuredMark(kara.id) },
      { name: "Abeyance Bead (Web)", qty: 1, conjured: { kind: "bead", until: 60 } },
      { name: "Scrivener's Scroll (Web)", qty: 1, conjured: { kind: "scroll" } },
      { name: "Rope", qty: 1 },
    ],
  });
  const names = () => party().inventory.map((item) => item.name);
  settleInfusions(world.campaign(), 0, 0);
  assert.equal(party().inventory[0].infusion, undefined, "the infusion of an artificer who is gone");
  vanishStrays(world.campaignId, kara.id);
  assert.ok(!names().includes("Pact Glaive"));
  fadeBeads(world.campaignId, 59);
  assert.ok(names().includes("Abeyance Bead (Web)"));
  fadeBeads(world.campaignId, 60);
  assert.ok(!names().includes("Abeyance Bead (Web)"));
  assert.ok(names().includes("Scrivener's Scroll (Web)"));
  await world.invoke("take_rest", { type: "long", kind: "long", reason: "night" });
  assert.deepEqual(names(), ["Longsword", "Rope"]);
});

finish();
