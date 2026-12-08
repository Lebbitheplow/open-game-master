// A player leaves a running table for good (issue 997,
// src/lib/leave-table-logic.ts, src/lib/dm/leave-table.ts): by themselves,
// or removed by whoever decides there. Their character is kept and taken
// out of play, everything that waited on them is settled, the story is told
// in one line, and the same character is back when the invite code seats
// its player again, which a removed player waits for.
import fs from "node:fs";
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { fakeModel, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-leave-table");

const logic = await import("../src/lib/leave-table-logic.ts");
const spotlight = await import("../src/lib/dm/spotlight-logic.ts");
const { XP_THRESHOLDS } = await import("../src/lib/srd/index.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const departures = await import("../src/lib/db/departures.ts");
const { createDmTurn, createPendingRoll, getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listRecentCampaignEvents } = await import("../src/lib/db/character-events.ts");
const { ensureRelationship, listRelationships } = await import("../src/lib/db/relationships.ts");
const sheets = await import("../src/lib/db/sheets.ts");
const maps = await import("../src/lib/db/battle-maps.ts");
const { lendCharacter } = await import("../src/lib/dm/lend-character.ts");
const { playingAsByCampaign } = sheets;

// ---- the rule, without a database ----

const AI = { ownerUserId: "owner", leadUserId: "lead", dmMode: "ai", humanDmUserId: null, assistantDmUserId: null };
const RUN = { ownerUserId: "owner", leadUserId: "lead", dmMode: "human", humanDmUserId: "gm", assistantDmUserId: "co" };
const STEERED = { ...RUN, dmMode: "steered", assistantDmUserId: null };

await test("anybody may leave by themselves; only whoever decides removes", () => {
  const ask = (askedBy, target, seats = AI, targetIsMember = true) => logic.leaveRefusal({ seats, askedBy, target, targetIsMember });
  assert.equal(ask("tom", "tom"), null, "a player leaves with nobody's leave");
  assert.equal(ask("lead", "tom"), null, "the lead removes at a table the AI runs");
  assert.equal(ask("lead", "lead"), null, "the lead may leave too");
  assert.equal(ask("tom", "sam")?.status, 403);
  assert.equal(ask("tom", "sam")?.key, "Only the party lead can do that.");
  assert.equal(ask("lead", "tom", RUN)?.key, "Only the Game Master can do that.", "the lead is a player where a person runs the game");
  assert.equal(ask("gm", "tom", RUN), null);
  assert.equal(ask("gm", "tom", STEERED), null, "a steering seat decides as a GM does");
  assert.equal(ask("lead", "stranger", AI, false)?.status, 404);
});

await test("the player who started the table, and the person in the GM's seat, stay", () => {
  const ask = (askedBy, target, seats = AI) => logic.leaveRefusal({ seats, askedBy, target, targetIsMember: true });
  assert.match(ask("owner", "owner").key, /You started this table/);
  assert.equal(ask("owner", "owner").status, 400);
  assert.match(ask("lead", "owner").key, /cannot be removed/);
  assert.match(ask("gm", "gm", RUN).key, /hand the Game Master's seat/);
  assert.match(ask("co", "gm", RUN).key, /has to be handed on/, "a co-GM does not remove the GM");
  // A co-GM leaves, or is removed by the GM: that seat simply empties.
  assert.equal(ask("co", "co", RUN), null);
  assert.equal(ask("gm", "co", RUN), null);
  // A leftover GM column at a table the AI runs holds nobody in place.
  assert.equal(ask("gm", "gm", { ...RUN, dmMode: "ai" }), null);
});

await test("the seats a leaver gives up", () => {
  assert.deepEqual(logic.seatsGivenUp(AI, "lead"), { lead: true, humanDm: false, assistantDm: false });
  assert.deepEqual(logic.seatsGivenUp(AI, "tom"), { lead: false, humanDm: false, assistantDm: false });
  assert.deepEqual(logic.seatsGivenUp(RUN, "co"), { lead: false, humanDm: false, assistantDm: true });
  assert.equal(logic.seatsGivenUp({ ...RUN, dmMode: "ai" }, "gm").humanDm, true, "the leftover column is cleared");
  assert.equal(logic.seatsGivenUp({ ...AI, leadUserId: "owner" }, "owner").lead, false);
});

await test("a returning character is brought up to the party's level, never down", () => {
  assert.deepEqual(logic.RETURN_XP, XP_THRESHOLDS, "the copy matches the rules' table");
  assert.equal(logic.returnExperience({ level: 1, xp: 0 }, 5), 6500);
  assert.equal(logic.returnExperience({ level: 3, xp: 900 }, 4), 2700);
  assert.equal(logic.returnExperience({ level: 5, xp: 6500 }, 5), null);
  assert.equal(logic.returnExperience({ level: 7, xp: 23000 }, 5), null, "never lowered");
  assert.equal(logic.returnExperience({ level: 3, xp: 7000 }, 5), null, "a level-up already owed is enough");
  assert.equal(logic.returnExperience({ level: 1, xp: 0, dead: true }, 5), null, "the dead earn nothing");
  assert.equal(logic.returnExperience({ level: 1, xp: 0 }, 0), null, "nobody to measure against");
});

await test("a spotlight stops naming a player who left", () => {
  const seat = (id, userId, more = {}) => ({ id, userId, isCompanion: false, playedBy: null, ...more });
  const kara = seat("kara", "sam");
  const bren = seat("bren", "tom");
  const both = spotlight.spotlightOn([kara, bren], "", false);
  const one = spotlight.spotlightWithout(both, "sam", ["kara"], [bren]);
  assert.deepEqual(one.userIds, ["tom"]);
  assert.equal(spotlight.spotlightWaiting(one), true);
  assert.equal(spotlight.spotlightWithout(spotlight.spotlightOn([kara], "", false), "sam", ["kara"], [bren]), null, "nobody else: it is let go");
  assert.equal(spotlight.spotlightWithout(both, "nobody", [], [kara, bren]), both, "untouched when it never named them");
  // Kept per character (several heroes each): the others' answers stand.
  const each = { ...spotlight.spotlightOn([kara, bren], "", true), respondedCharacterIds: ["bren"], respondedUserIds: ["tom"] };
  const left = spotlight.spotlightWithout(each, "sam", ["kara"], [bren]);
  assert.deepEqual(left.characterIds, ["bren"]);
  assert.equal(spotlight.spotlightWaiting(left), false, "everyone still there has answered");
});

// ---- at a table ----

const model = await fakeModel();

// Three players at a table the AI runs: Ilse is the owner's (and so the
// lead's), Bren is Tom's, Kara is Sam's.
async function table(options = {}) {
  const world = await openWorld({ campaign: { maxPlayers: 8 }, ...options });
  model.pointAt(world);
  const ilse = world.addHero({ name: "Ilse", abilities: { dex: 10 } });
  const bren = world.addHero({ name: "Bren", abilities: { dex: 10 } });
  const kara = world.addHero({ name: "Kara", abilities: { dex: 10 } });
  return { world, ilse, bren, kara, lead: world.owner, tom: { id: bren.userId }, sam: { id: kara.userId } };
}

const partyNames = (world) => sheets.listSheets(world.campaignId).map((sheet) => sheet.name);
const lastLines = (world, count = 6) => listRecentMessages(world.campaignId, count).map((line) => line.content);

async function call(world, user, route, method, params = {}, body) {
  world.signIn(user);
  const handlers = await world.route(route);
  const response = await handlers[method](
    new Request("http://test/", {
      method,
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ campaignId: world.campaignId, ...params }) },
  );
  return { status: response.status, body: await response.json() };
}
const leave = (world, user) => call(world, user, "campaigns/[campaignId]/members/me", "DELETE");
const remove = (world, user, userId) => call(world, user, "campaigns/[campaignId]/members/[userId]", "DELETE", { userId });
const letBack = (world, user, userId) => call(world, user, "campaigns/[campaignId]/members/[userId]", "PATCH", { userId }, { mayRejoin: true });
const gone = (world, user) => call(world, user, "campaigns/[campaignId]/companions/gone", "GET");
const join = (world, userId) => campaigns.joinByInviteCode(userId, world.campaign().inviteCode);

await test("leaving keeps the character and takes them out of play", async () => {
  const { world, kara, sam, lead } = await table();
  world.say("player", "I check the door.", kara);
  const left = await leave(world, sam);
  assert.equal(left.status, 200);
  assert.equal(campaigns.isCampaignMember(world.campaignId, sam.id), false);
  assert.deepEqual(partyNames(world), ["Ilse", "Bren"], "nothing that asks for the party finds her");
  assert.equal(world.sheet(kara.id)?.name, "Kara", "the sheet is kept, so her lines keep her name");
  assert.deepEqual(sheets.listAwaySheets(world.campaignId).map((sheet) => sheet.id), [kara.id]);
  assert.equal(sheets.sheetIsAway(kara.id), true);
  const departure = departures.getDeparture(world.campaignId, sam.id);
  assert.equal(departure.removedBy, null);
  assert.equal(departure.mayRejoin, true, "a player who left may always come back");
  assert.match(lastLines(world).at(-1), /^Kara has left the party\. Write them out of the scene/);
  assert.ok(listRecentCampaignEvents(world.campaignId).some((event) => /Kara left the party/.test(event.summary)), "the chronicle records it");
  assert.equal(playingAsByCampaign(sam.id).has(world.campaignId), false, "their home screen stops naming her there");
  // A second leave is a stranger's request.
  assert.equal((await leave(world, sam)).status, 404);
  // The table she left tells her so, rather than "not found".
  const refused = await gone(world, sam);
  assert.equal(refused.status, 404);
  assert.match(refused.body.error, /no longer at this table/);
  assert.equal((await gone(world, world.addUser("stranger"))).body.error, "Campaign not found.");
  assert.equal((await gone(world, lead)).status, 200);
});

await test("the route: only whoever decides removes, and the owner stays", async () => {
  const { world, kara, bren, lead, tom, sam } = await table();
  assert.equal((await remove(world, tom, sam.id)).status, 403);
  assert.deepEqual(partyNames(world), ["Ilse", "Bren", "Kara"]);
  assert.equal((await remove(world, lead, "nobody-here")).status, 404);
  const own = await leave(world, lead);
  assert.equal(own.status, 400);
  assert.match(own.body.error, /You started this table/);
  assert.equal((await remove(world, lead, sam.id)).status, 200);
  assert.deepEqual(partyNames(world), ["Ilse", "Bren"]);
  const departure = departures.getDeparture(world.campaignId, sam.id);
  assert.equal(departure.removedBy, lead.id);
  assert.equal(departure.mayRejoin, false, "the invite code is shut to a removed player");
  const { listNotifications } = await import("../src/lib/db/notifications.ts");
  assert.match(listNotifications(sam.id)[0].body, /no longer at this table/, "the removed player is told once");
  assert.equal(listNotifications(tom.id).length, 0);
  assert.equal(world.sheet(bren.id).userId, tom.id);
  assert.equal(world.sheet(kara.id).userId, sam.id, "the character stays its player's");
});

await test("the GM decides at a table a person runs, and gives the seat up before leaving", async () => {
  const { world, lead, tom, sam } = await table();
  const gm = world.addUser("gm");
  world.addHero({ name: "Spare", user: gm });
  campaigns.setDmMode(world.campaignId, "human", gm.id);
  campaigns.setHumanDm(world.campaignId, gm.id);
  assert.equal((await remove(world, lead, sam.id)).status, 403, "the lead is a player there");
  const own = await leave(world, gm);
  assert.equal(own.status, 400);
  assert.match(own.body.error, /hand the Game Master's seat/);
  assert.equal((await remove(world, gm, sam.id)).status, 200);
  // A co-GM who leaves empties that seat.
  campaigns.setAssistantDm(world.campaignId, tom.id);
  assert.equal((await leave(world, tom)).status, 200);
  assert.equal(world.campaign().assistantDmUserId, null);
});

await test("a removed player is refused at the invite code until whoever decides lets them back", async () => {
  const { world, kara, lead, tom, sam } = await table();
  world.patch(kara.id, { gold: 37 });
  await remove(world, lead, sam.id);
  const refused = join(world, sam.id);
  assert.match(refused.error, /You were removed from that table/);
  assert.equal((await letBack(world, tom, sam.id)).status, 403);
  assert.equal((await letBack(world, lead, tom.id)).status, 404, "nobody by that id has left");
  assert.equal((await call(world, lead, "campaigns/[campaignId]/members/[userId]", "PATCH", { userId: sam.id }, { mayRejoin: false })).status, 400);
  assert.equal((await letBack(world, lead, sam.id)).status, 200);
  const back = join(world, sam.id);
  assert.equal(back.returned, true);
  assert.equal(departures.getDeparture(world.campaignId, sam.id), null);
  assert.deepEqual(partyNames(world), ["Ilse", "Bren", "Kara"], "the same character is in play again");
  assert.equal(world.sheet(kara.id).gold, 37, "as they left it");
});

await test("a player who left comes back through the join route, even where newcomers are not taken", async () => {
  const { world, kara, sam } = await table();
  await leave(world, sam);
  assert.equal(world.campaign().gameSettings.midGameJoinOpen, false, "this table takes no newcomers mid-game");
  assert.match(join(world, world.addUser("newcomer").id).error, /already started/);
  world.signIn(sam);
  const { POST } = await world.route("campaigns/join");
  const response = await POST(
    new Request("http://test/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ inviteCode: world.campaign().inviteCode }) }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(partyNames(world), ["Ilse", "Bren", "Kara"]);
  assert.match(lastLines(world).at(-1), /^\[New adventurer\] Kara is back with the party\. Bring them back into the scene/);
  assert.ok(listRecentCampaignEvents(world.campaignId).some((event) => /Kara came back to the party/.test(event.summary)));
  assert.equal(world.sheet(kara.id).xp, 0, "a party at their own level changes nothing");
});

await test("coming back to a party that has moved on, the character is owed the levels", async () => {
  const { world, ilse, bren, kara, sam } = await table();
  await leave(world, sam);
  for (const id of [ilse.id, bren.id]) {
    getDatabase().prepare(`UPDATE character_sheets SET level = 5, xp = 6500 WHERE id = ?`).run(id);
  }
  getDatabase().prepare(`UPDATE table_departures SET may_rejoin = 1 WHERE campaign_id = ?`).run(world.campaignId);
  const { returnToTable } = await import("../src/lib/dm/leave-table.ts");
  assert.equal(join(world, sam.id).returned, true);
  returnToTable(world.campaign(), sam.id);
  assert.equal(world.sheet(kara.id).xp, 6500, "the experience for the party's level");
  assert.equal(world.sheet(kara.id).level, 1, "the levels are the player's to take, through the level-up");
  assert.ok(listRecentCampaignEvents(world.campaignId).some((event) => event.kind === "level_up" && /level 5/.test(event.summary)));
});

await test("in a fight their turn passes on, and they leave the order and the board", async () => {
  const { world, ilse, bren, kara, lead, tom, sam } = await table();
  const kit = await combatKit(world);
  await kit.fight(1, { heroFaces: { [kara.id]: 19, [ilse.id]: 12, [bren.id]: 8 }, enemyFace: 1 });
  const order = () => world.encounter().order.filter((entry) => entry.kind === "pc").map((entry) => entry.name);
  const current = () => world.encounter().order[world.encounter().turnIndex];
  assert.equal(current().characterId, kara.id);
  const board = maps.getBattleMapForEncounter(world.encounter().id);
  assert.ok(maps.getTokenByRef(board.id, kara.id), "she stands on the board");
  assert.equal((await remove(world, lead, sam.id)).status, 200);
  assert.deepEqual(order(), ["Ilse", "Bren"]);
  assert.equal(current().characterId, ilse.id, "the turn is the next in line's");
  const floor = campaigns.getFloor(world.campaignId);
  assert.deepEqual((floor.mode === "hold" ? floor.next : floor).userIds, [lead.id]);
  assert.equal(maps.getTokenByRef(board.id, kara.id), null);
  // One who was not acting leaves and the turn stays where it is.
  assert.equal((await leave(world, tom)).status, 200);
  assert.deepEqual(order(), ["Ilse"]);
  assert.equal(current().characterId, ilse.id);
  await settleQueue(world.campaignId);
});

await test("the dice asked of them are taken off the table", async () => {
  const { world, kara, bren, tom, sam } = await table();
  const turn = createDmTurn(world.campaignId, [], "ai");
  const ask = (sheet, userId) =>
    createPendingRoll({ campaignId: world.campaignId, turnId: turn.id, toolCallId: null, userId, characterId: sheet.id, kind: "skill_check", detail: "stealth", expression: "1d20+2", advantage: "none", dc: 12, reason: "" });
  const hers = ask(kara, sam.id);
  const his = ask(bren, tom.id);
  await leave(world, sam);
  assert.equal(getPendingRoll(hers.id).status, "fallback", "nobody is left to throw it");
  assert.match(getPendingRoll(hers.id).combatNote, /left the table before this was rolled/);
  assert.equal(getPendingRoll(his.id).status, "pending", "the others keep theirs");
  await settleQueue(world.campaignId);
});

await test("a spotlight that waited on them alone is let go", async () => {
  const { world, kara, bren, tom, sam } = await table();
  campaigns.setFloor(world.campaignId, spotlight.spotlightOn([world.sheet(kara.id)], "Kara?", false));
  await leave(world, sam);
  assert.equal(campaigns.getFloor(world.campaignId).mode, "open");
  // Named with another: the other is still waited on.
  const second = await table();
  campaigns.setFloor(second.world.campaignId, spotlight.spotlightOn([second.world.sheet(second.kara.id), second.world.sheet(second.bren.id)], "Both?", false));
  await leave(second.world, second.sam);
  const floor = campaigns.getFloor(second.world.campaignId);
  assert.equal(floor.mode, "spotlight");
  assert.deepEqual(floor.userIds, [second.tom.id]);
  await settleQueue(world.campaignId);
  await settleQueue(second.world.campaignId);
  void bren;
  void tom;
});

await test("characters in other hands go home, and the lead's seat falls to the owner", async () => {
  const { world, ilse, bren, kara, lead, tom, sam } = await table();
  // Tom plays Kara for Sam; Sam's own hero is nobody's but his.
  lendCharacter(world.campaign(), kara.id, tom.id);
  assert.equal(world.sheet(kara.id).playedBy, tom.id);
  campaigns.setPartyLead(world.campaignId, tom.id);
  assert.equal(world.campaign().leadUserId, tom.id);
  // Tom, now the lead, leaves: Kara goes back to Sam, the lead to the owner.
  assert.equal((await leave(world, tom)).status, 200);
  assert.equal(world.sheet(kara.id).playedBy, null);
  assert.ok(lastLines(world, 8).some((line) => /Kara is back in/.test(line)));
  assert.equal(world.campaign().leadUserId, lead.id);
  // A character lent out whose own player leaves is nobody's stand-in job.
  lendCharacter(world.campaign(), kara.id, lead.id);
  assert.equal((await remove(world, lead, sam.id)).status, 200);
  assert.equal(world.sheet(kara.id).playedBy, null);
  assert.deepEqual(partyNames(world), ["Ilse"]);
  void ilse;
  void bren;
});

await test("their bonds are set aside while they are away", async () => {
  const { world, kara, bren, sam } = await table();
  for (const hero of [kara, bren]) {
    ensureRelationship({ campaignId: world.campaignId, characterId: hero.id, characterName: hero.name, subjectKind: "npc", subjectName: "Old Marta" });
  }
  assert.equal(listRelationships(world.campaignId).length, 2);
  await leave(world, sam);
  assert.deepEqual(listRelationships(world.campaignId).map((bond) => bond.characterName), ["Bren"]);
  join(world, sam.id);
  assert.equal(listRelationships(world.campaignId).length, 2, "and back with them");
});

await test("the Gone list: everyone sees who left, whoever decides can act on it", async () => {
  const { world, kara, lead, tom, sam } = await table();
  world.patch(kara.id, { equipment: [{ name: "Key of the Vault", qty: 1 }], notes: "private to Sam" });
  await remove(world, lead, sam.id);
  const forTom = (await gone(world, tom)).body.gone;
  assert.equal(forTom.length, 1);
  assert.equal(forTom[0].kind, "hero");
  assert.equal(forTom[0].name, "Kara");
  assert.equal(forTom[0].sheetId, kara.id, "the story log keeps her lines hers");
  assert.equal(forTom[0].how, logic.LEFT_TABLE_HOW);
  assert.equal("sheet" in forTom[0], false, "a player is sent no sheet");
  assert.equal("mayRejoin" in forTom[0], false);
  const forLead = (await gone(world, lead)).body.gone[0];
  assert.equal(forLead.mayRejoin, false);
  assert.equal(forLead.sheet.equipment[0].name, "Key of the Vault");
  assert.equal(forLead.sheet.notes, "", "her notes stay her player's");
  // Adjust still works on her, and puts no card back on the table.
  const edited = await call(world, lead, "campaigns/[campaignId]/sheets/[sheetId]", "PATCH", { sheetId: kara.id }, { equipment: [], reason: "The party keeps the key." });
  assert.equal(edited.status, 200);
  assert.deepEqual(world.sheet(kara.id).equipment, []);
  assert.deepEqual(partyNames(world), ["Ilse", "Bren"]);
  // A player removed before they had a character can still be let back.
  const late = world.addUser("late");
  const status = world.campaign().status;
  campaigns.setCampaignStatus(world.campaignId, "lobby");
  join(world, late.id);
  campaigns.setCampaignStatus(world.campaignId, status);
  await remove(world, lead, late.id);
  const rows = (await gone(world, lead)).body.gone;
  assert.ok(rows.some((row) => row.kind === "player" && row.userId === late.id && row.mayRejoin === false));
  assert.equal((await gone(world, tom)).body.gone.some((row) => row.kind === "player"), false, "which only whoever decides is shown");
});

await test("a rewind cannot put them back in a fight", async () => {
  const { world, ilse, bren, kara, sam } = await table();
  const kit = await combatKit(world);
  await kit.fight(1, { heroFaces: { [ilse.id]: 19, [kara.id]: 12, [bren.id]: 8 }, enemyFace: 1 });
  const before = world.encounter();
  const board = maps.getBattleMapForEncounter(before.id);
  const token = maps.getTokenByRef(board.id, kara.id);
  await leave(world, sam);
  // The fight and the board as the chapter's snapshot would restore them.
  const db = getDatabase();
  db.prepare(`UPDATE encounters SET order_json = ?, turn_index = ? WHERE id = ?`).run(
    JSON.stringify(before.order),
    before.order.findIndex((entry) => entry.characterId === kara.id),
    before.id,
  );
  maps.insertToken({ mapId: board.id, campaignId: world.campaignId, kind: "pc", refId: kara.id, name: "Kara", x: token.x, y: token.y });
  db.prepare(`UPDATE character_sheets SET played_by = ? WHERE id = ?`).run(sam.id, bren.id);
  departures.sweepAwayFromRestored(world.campaignId);
  const after = world.encounter();
  assert.equal(after.order.some((entry) => entry.characterId === kara.id), false);
  assert.equal(after.order[after.turnIndex].characterId, bren.id, "the pointer rests on the next still there");
  assert.equal(maps.getTokenByRef(board.id, kara.id), null);
  assert.equal(world.sheet(bren.id).playedBy, null, "and nobody is left in a leaver's hands");
  assert.ok(departures.getDeparture(world.campaignId, sam.id), "the departure itself is not the rewind's to undo");
  // Both ways a table is put back run the sweep: a chapter rewind, and one
  // turn taken back.
  for (const file of ["../src/lib/dm/rollback.ts", "../src/lib/dm/turn-revert-run.ts"]) {
    const source = fs.readFileSync(new URL(file, import.meta.url), "utf8").replace(/\r\n/g, "\n");
    assert.match(source, /\n\s+sweepAwayFromRestored\(campaignId\);\n/, `${file} sweeps the departed out of what it restored`);
  }
  await settleQueue(world.campaignId);
});

await test("a plan and a vote stop waiting on them", async () => {
  const { world, ilse, bren, kara, lead, tom, sam } = await table();
  const { currentCoordination, openCoordination, stageCoordination } = await import("../src/lib/dm/coordination.ts");
  const opened = openCoordination(world.campaign(), lead.id, { characterIds: [], prompt: "The gate" });
  assert.ok("phase" in opened, opened.error);
  stageCoordination(world.campaignId, lead.id, { kind: "plan", characterId: ilse.id, text: "I hold the rope.", state: "ready" });
  stageCoordination(world.campaignId, tom.id, { kind: "plan", characterId: bren.id, text: "I climb.", state: "ready" });
  assert.equal(currentCoordination(world.campaignId)?.entries.length, 3, "still waiting on Kara");
  const { insertDispute, openVote, castVote, getDispute } = await import("../src/lib/db/disputes.ts");
  const line = world.say("dm", "The gate holds.");
  const dispute = insertDispute({ campaignId: world.campaignId, messageId: line.id, raisedByUserId: tom.id, reason: "It was open.", seq: campaigns.allocateSeq(world.campaignId) });
  openVote(dispute.id, [lead.id, tom.id, sam.id]);
  castVote(dispute.id, lead.id, "overrule");
  castVote(dispute.id, tom.id, "overrule");
  assert.equal(getDispute(dispute.id).status, "voting", "one ballot short");
  await leave(world, sam);
  assert.equal(currentCoordination(world.campaignId), null, "the plan resolved without her");
  assert.ok(lastLines(world, 12).some((content) => content === "I climb."));
  assert.equal(getDispute(dispute.id).status, "overruled", "and the vote closed on the ballots cast");
  void kara;
  await settleQueue(world.campaignId);
});

// ---- found in review (integration 2026-12-05) ----

await test("a spell they held ends when they leave", async () => {
  const { world, kara, sam } = await table();
  world.patch(kara.id, { concentratingOn: "Bless" });
  await leave(world, sam);
  assert.equal(world.sheet(kara.id).concentratingOn ?? null, null, "nobody at the table holds it any more");
});

await test("the seat is as they left it when they come back: the mute, the character fielded, the dice", async () => {
  const { world, sam } = await table();
  const { isMemberMuted, setMemberMuted } = await import("../src/lib/db/moderation.ts");
  const second = world.addHero({ name: "Second", user: sam });
  getDatabase().prepare(`UPDATE campaign_members SET active_character_id = ? WHERE campaign_id = ? AND user_id = ?`).run(second.id, world.campaignId, sam.id);
  setMemberMuted(world.campaignId, sam.id, true);
  campaigns.setMemberRealDice(world.campaignId, sam.id, true);
  await leave(world, sam);
  assert.equal(join(world, sam.id).returned, true);
  assert.equal(isMemberMuted(world.campaignId, sam.id), true, "leaving and rejoining lifts no mute");
  assert.equal(sheets.getSheetForUser(world.campaignId, sam.id).id, second.id, "the character they fielded is the one back in play");
  const seat = campaigns.listMembers(world.campaignId).find((member) => member.userId === sam.id);
  assert.equal(seat.useRealDice, true);
  assert.equal(seat.ready, false, "a fresh seat readies up again");
  // A row kept by a build before the seat was: nothing to put back, no harm.
  await leave(world, sam);
  getDatabase().prepare(`UPDATE table_departures SET seat_json = NULL WHERE campaign_id = ?`).run(world.campaignId);
  assert.equal(join(world, sam.id).returned, true);
  assert.equal(isMemberMuted(world.campaignId, sam.id), false);
});

await test("a removed player is out of the call", async () => {
  const { world, lead, sam, tom } = await table();
  const mesh = await import("../src/lib/voice/mesh.ts");
  mesh.meshJoin(world.campaignId, sam.id, "sam");
  mesh.meshJoin(world.campaignId, tom.id, "tom");
  await remove(world, lead, sam.id);
  assert.equal(mesh.meshJoined(world.campaignId, sam.id), false, "they hear no more of the table");
  assert.equal(mesh.meshJoined(world.campaignId, tom.id), true);
  // The server-relayed call is left the same way, on the same line.
  const source = fs.readFileSync(new URL("../src/lib/dm/leave-table.ts", import.meta.url), "utf8");
  assert.match(source, /leaveRoom\(campaign\.id, userId\)/);
});

await test("a floor a rewind restores does not wait on them", async () => {
  const { floorWithoutDeparted } = await import("../src/lib/dm/departed-floor.ts");
  // A spotlight on them alone gives way; one that named another waits on the other.
  const { world, kara, bren, sam, tom } = await table();
  const alone = spotlight.spotlightOn([world.sheet(kara.id)], "Kara?", false);
  const both = spotlight.spotlightOn([world.sheet(kara.id), world.sheet(bren.id)], "Both?", false);
  assert.equal(floorWithoutDeparted(world.campaignId), null, "nobody has left: the floor is left alone");
  await leave(world, sam);
  campaigns.setFloor(world.campaignId, alone);
  assert.equal(floorWithoutDeparted(world.campaignId).mode, "open");
  campaigns.setFloor(world.campaignId, { mode: "hold", next: both });
  const held = floorWithoutDeparted(world.campaignId);
  assert.equal(held.mode, "hold", "a hold stays a hold");
  assert.deepEqual(held.next.userIds, [tom.id]);
  assert.equal(floorWithoutDeparted(world.campaignId), null, "and it is settled once");
  await settleQueue(world.campaignId);
  // A fight restored on their turn: the floor follows the pointer the sweep moved.
  const fought = await table();
  const kit = await combatKit(fought.world);
  await kit.fight(1, { heroFaces: { [fought.kara.id]: 19, [fought.bren.id]: 12, [fought.ilse.id]: 8 }, enemyFace: 1 });
  const before = fought.world.encounter();
  const hers = campaigns.getFloor(fought.world.campaignId);
  await leave(fought.world, fought.sam);
  getDatabase()
    .prepare(`UPDATE encounters SET order_json = ?, turn_index = ? WHERE id = ?`)
    .run(JSON.stringify(before.order), before.order.findIndex((entry) => entry.characterId === fought.kara.id), before.id);
  campaigns.setFloor(fought.world.campaignId, hers);
  departures.sweepAwayFromRestored(fought.world.campaignId);
  const floor = floorWithoutDeparted(fought.world.campaignId);
  assert.equal(floor.mode, "initiative");
  assert.deepEqual(floor.userIds, [fought.tom.id], "the turn is the next in line's on the floor too");
  for (const file of ["../src/lib/dm/rollback.ts", "../src/lib/dm/turn-revert-run.ts"]) {
    const source = fs.readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, /floorWithoutDeparted\(campaignId\)/, `${file} settles the floor it restored`);
  }
  await settleQueue(fought.world.campaignId);
});

await test("the table's line and the removed player's notice are in the table's language", async () => {
  const { world, lead, sam } = await table();
  getDatabase().prepare(`UPDATE campaigns SET game_settings_json = json_set(game_settings_json, '$.tableLanguage', 'french') WHERE id = ?`).run(world.campaignId);
  await remove(world, lead, sam.id);
  assert.match(lastLines(world).at(-1), /^Kara a quitté le groupe\./);
  const { listNotifications } = await import("../src/lib/db/notifications.ts");
  assert.match(listNotifications(sam.id)[0].body, /: Tu n’es plus à cette table\./);
});

await test("a clean-up that fails part way leaves the table as it was", async () => {
  const { world, kara, sam } = await table();
  campaigns.setFloor(world.campaignId, spotlight.spotlightOn([world.sheet(kara.id)], "Kara?", false));
  // A stored floor nothing can read: the step after the seat is given up throws.
  const { leaveTable } = await import("../src/lib/dm/leave-table.ts");
  getDatabase().exec(`CREATE TEMP TRIGGER leave_fails BEFORE UPDATE OF floor_json ON main.campaigns BEGIN SELECT RAISE(ABORT, 'the floor would not save'); END`);
  try {
    assert.throws(() => leaveTable(world.campaign(), sam.id, null), /the floor would not save/);
  } finally {
    getDatabase().exec(`DROP TRIGGER leave_fails`);
  }
  assert.equal(campaigns.isCampaignMember(world.campaignId, sam.id), true, "she is still seated");
  assert.equal(departures.getDeparture(world.campaignId, sam.id), null);
  assert.deepEqual(partyNames(world), ["Ilse", "Bren", "Kara"]);
  // And asked again, it goes through whole.
  assert.equal((await leave(world, sam)).status, 200);
  assert.equal(campaigns.getFloor(world.campaignId).mode, "open");
  await settleQueue(world.campaignId);
});

model.close();
finish();
