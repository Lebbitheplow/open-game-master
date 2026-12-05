// A player's character played by another player for a while (issue 997,
// src/lib/lent-character-logic.ts, PATCH sheets/[sheetId]/played-by). The
// one who decides hands a character to another player; from then on that
// player has its turn in a fight, answers a spotlight on it, is asked for its
// dice and may speak as it, and its own player may not, until the character
// goes back: when the decider or its own player says so, or at End session.
// The sheet stays its owner's throughout.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-lent-character");

const logic = await import("../src/lib/lent-character-logic.ts");
const { borrowedCharacters, initiativeCharacter, resolveActionCharacter, borrowerReactors } = await import("../src/lib/player-characters.ts");
const spotlight = await import("../src/lib/dm/spotlight-logic.ts");
const { campaignSeats, getFloor, setDmMode, setFloor, setHumanDm } = await import("../src/lib/db/campaigns.ts");
const { createDmTurn, createPendingRoll, getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { borrowerNow, turnUserId } = await import("../src/lib/dm/companion-command.ts");
const { lendCharacter, returnLentCharacters } = await import("../src/lib/dm/lend-character.ts");
const { answerSpotlight } = await import("../src/lib/dm/spotlight-answer.ts");
const { actingSheetFor, lentRefusal, ownSheetFor } = await import("../src/lib/character-seat.ts");
const { mayReadNotes } = await import("../src/lib/dm/sheet-view.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");

// ---- the rule, without a database ----

const hero = (id, userId, more = {}) => ({ id, userId, name: id, isCompanion: false, playedBy: null, ...more });
const AI = { leadUserId: "lead", dmMode: "ai", humanDmUserId: null, assistantDmUserId: null };
const RUN = { leadUserId: "lead", dmMode: "human", humanDmUserId: "gm", assistantDmUserId: null };
const STEERED = { leadUserId: "lead", dmMode: "steered", humanDmUserId: "gm", assistantDmUserId: null };
const EMPTY_SEAT = { leadUserId: "lead", dmMode: "human", humanDmUserId: null, assistantDmUserId: null };

await test("a character is played by whoever holds it, else by its own player", () => {
  const kara = hero("kara", "sam");
  assert.equal(logic.playerIdOf(kara), "sam");
  assert.equal(logic.borrowerOf(kara), null);
  const lent = { ...kara, playedBy: "tom" };
  assert.equal(logic.playerIdOf(lent), "tom");
  assert.equal(logic.borrows(lent, "tom"), true);
  assert.equal(logic.borrows(lent, "sam"), false);
  assert.equal(logic.lentOut(lent, "sam"), true);
  assert.equal(logic.lentOut(lent, "tom"), false);
  // Named as its own player's, a character is nobody's loan.
  assert.equal(logic.borrowerOf({ ...kara, playedBy: "sam" }), null);
  // An ally the GM plays is commanded, never lent.
  assert.equal(logic.borrowerOf({ ...kara, isCompanion: true, playedBy: "tom" }), null);
});

await test("the GM decides where a person holds the seat, the party lead otherwise", () => {
  assert.equal(logic.decidesLending(AI, "lead"), true);
  assert.equal(logic.decidesLending(AI, "tom"), false);
  assert.equal(logic.decidesLending(RUN, "gm"), true);
  assert.equal(logic.decidesLending(RUN, "lead"), false, "the lead is a player at a table a person runs");
  assert.equal(logic.decidesLending(STEERED, "gm"), true, "a steering seat counts as the table's GM");
  assert.equal(logic.decidesLending(STEERED, "lead"), false);
  assert.equal(logic.decidesLending(EMPTY_SEAT, "lead"), true, "nobody in the seat: the lead decides");
});

await test("a hand-over is refused with the reason", () => {
  const kara = hero("kara", "sam");
  const sheets = [kara, hero("bren", "tom"), hero("ilse", "lead"), hero("pip", "bot", { isCompanion: true })];
  const ask = (askedBy, next, seats = AI, sheet = kara) => logic.lendRefusal({ sheet, sheets, seats, askedBy, next });
  assert.equal(ask("lead", "tom"), null);
  assert.equal(ask("tom", "tom")?.status, 403, "a player may not take a character");
  assert.equal(ask("tom", "tom")?.key, "Only the party lead can do that.");
  assert.equal(ask("lead", "tom", RUN)?.key, "Only the Game Master can do that.");
  assert.equal(ask("gm", "tom", RUN), null);
  assert.equal(ask("lead", "sam")?.status, 400, "not to its own player");
  assert.equal(ask("lead", "stranger")?.status, 400, "only a player at the table");
  assert.equal(ask("gm", "gm", RUN)?.status, 400, "a GM seat holds no party slot");
  assert.equal(ask("lead", "tom", AI, sheets[3])?.status, 404, "an ally is not lent");
  // Giving back: the decider, or the character's own player. Nobody else.
  assert.equal(ask("lead", null), null);
  assert.equal(ask("sam", null), null);
  assert.equal(ask("tom", null)?.status, 403);
});

await test("the holder acts as the character; its own player does not", () => {
  const kara = hero("kara", "sam", { playedBy: "tom" });
  const bren = hero("bren", "tom");
  const sheets = [kara, bren];
  assert.deepEqual(borrowedCharacters(sheets, "tom").map((sheet) => sheet.id), ["kara"]);
  assert.equal(initiativeCharacter(sheets, "tom", "kara")?.id, "kara", "her turn is the holder's");
  assert.equal(initiativeCharacter(sheets, "sam", "kara"), null, "and not her own player's");
  const act = (userId, more = {}) => resolveActionCharacter({ sheets, userId, selectedId: userId === "tom" ? "bren" : "kara", ...more });
  // Out of a fight the holder names her, or speaks as their own hero.
  assert.equal(act("tom", { characterId: "kara" }).sheet?.id, "kara");
  assert.equal(act("tom").sheet?.id, "bren");
  // In a fight, on her turn, the holder's move is hers with nobody named.
  assert.equal(act("tom", { initiativeId: "kara" }).sheet?.id, "kara");
  // On another turn she waits, and reacts when named.
  assert.equal(act("tom", { characterId: "kara", initiativeId: "bren" }).status, 409);
  assert.equal(act("tom", { characterId: "kara", initiativeId: "bren", reaction: true }).sheet?.id, "kara");
  // Her own player is told who has her, and keeps table talk.
  const refused = act("sam");
  assert.equal(refused.status, 409);
  assert.match(refused.error, /in another player's hands/);
  assert.equal(act("sam", { characterId: "kara" }).status, 409);
  assert.equal(act("sam", { talk: true }).sheet?.id, "kara");
  // Given back, she is her own player's again and the holder's no more.
  const back = [{ ...kara, playedBy: null }, bren];
  assert.equal(resolveActionCharacter({ sheets: back, userId: "sam", selectedId: "kara" }).sheet?.id, "kara");
  assert.equal(resolveActionCharacter({ sheets: back, userId: "tom", selectedId: "bren", characterId: "kara" }).status, 404);
});

await test("the holder's reactions: the borrowed hero beside their own, and their own beside the borrowed", () => {
  const sheets = [hero("kara", "sam", { playedBy: "tom" }), hero("bren", "tom")];
  assert.deepEqual(borrowerReactors(sheets, "tom", "bren", "bren").map((sheet) => sheet.id), ["kara"]);
  assert.deepEqual(borrowerReactors(sheets, "tom", "kara", "bren").map((sheet) => sheet.id), ["bren"]);
  assert.deepEqual(borrowerReactors(sheets, "sam", "kara", "kara"), [], "nothing for a player who holds nobody");
});

await test("a spotlight on a lent character waits on its holder, each character for itself", () => {
  const kara = hero("kara", "sam", { playedBy: "tom" });
  const bren = hero("bren", "tom");
  const floor = spotlight.spotlightOn([kara], "What does Kara do?", false);
  assert.deepEqual(floor.userIds, ["tom"]);
  assert.deepEqual(floor.characterIds, ["kara"], "kept per character: its holder plays a hero of their own");
  assert.equal(spotlight.spotlightNames(floor, kara), true);
  assert.equal(spotlight.spotlightNames(floor, bren), false, "the holder's own hero does not answer for her");
  // A spotlight with nobody lent stays as it was.
  assert.equal(spotlight.spotlightOn([bren], "", false).characterIds, undefined);
});

await test("a spotlight follows a character that changes hands", () => {
  const before = hero("kara", "sam");
  const bren = hero("bren", "tom");
  const waiting = spotlight.spotlightOn([before], "", false);
  const lent = { ...before, playedBy: "tom" };
  const moved = spotlight.spotlightRehanded(waiting, lent, "sam", [lent, bren]);
  assert.deepEqual(moved.userIds, ["tom"]);
  assert.deepEqual(moved.characterIds, ["kara"]);
  assert.equal(spotlight.spotlightWaiting(moved), true);
  // And back again.
  const back = spotlight.spotlightRehanded(moved, before, "tom", [before, bren]);
  assert.deepEqual(back.userIds, ["sam"]);
  // A player who had already answered keeps their answer.
  const answered = { ...waiting, respondedUserIds: ["sam"] };
  assert.equal(spotlight.spotlightRehanded(answered, lent, "sam", [lent, bren]), answered);
});

// ---- at a table ----

// Three players at a table the AI runs: Ilse is the lead's, Bren is Tom's,
// Kara is Sam's.
async function table() {
  const world = await openWorld({ campaign: { maxPlayers: 8 } });
  const ilse = world.addHero({ name: "Ilse", abilities: { dex: 10 } });
  const bren = world.addHero({ name: "Bren", abilities: { dex: 10 } });
  const kara = world.addHero({ name: "Kara", abilities: { dex: 10 } });
  return { world, ilse, bren, kara, lead: world.owner, tom: { id: bren.userId }, sam: { id: kara.userId } };
}

const floorUsers = (world) => {
  const floor = getFloor(world.campaignId);
  return (floor.mode === "hold" ? floor.next : floor).userIds;
};

async function patch(world, user, sheetId, playedBy) {
  world.signIn(user);
  const { PATCH } = await world.route("campaigns/[campaignId]/sheets/[sheetId]/played-by");
  const response = await PATCH(
    new Request("http://test/", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playedBy }) }),
    { params: Promise.resolve({ campaignId: world.campaignId, sheetId }) },
  );
  return { status: response.status, body: await response.json() };
}

await test("the route: the lead hands a character over, and only the lead", async () => {
  const { world, kara, bren, lead, tom, sam } = await table();
  const stranger = world.addUser("stranger");
  assert.equal((await patch(world, stranger, kara.id, tom.id)).status, 404, "a stranger is told nothing of the table");
  assert.equal((await patch(world, tom, kara.id, tom.id)).status, 403);
  assert.equal(world.sheet(kara.id).playedBy, null);
  assert.equal((await patch(world, lead, kara.id, "nobody-here")).status, 400);
  assert.equal((await patch(world, lead, kara.id, sam.id)).status, 400);
  assert.equal((await patch(world, lead, kara.id, 7)).status, 400, "a body that names nobody is a bad request");

  const lent = await patch(world, lead, kara.id, tom.id);
  assert.equal(lent.status, 200);
  assert.equal(lent.body.sheet.playedBy, tom.id);
  assert.equal(world.sheet(kara.id).playedBy, tom.id);
  assert.equal(world.sheet(kara.id).userId, sam.id, "the sheet stays its owner's");
  const line = listRecentMessages(world.campaignId, 5).at(-1);
  assert.equal(line.authorType, "system");
  assert.match(line.content, /plays Kara for now/);

  // The holder cannot keep her from her own player, nor hand her on.
  assert.equal((await patch(world, tom, kara.id, null)).status, 403);
  assert.equal((await patch(world, tom, bren.id, sam.id)).status, 403);
  // Her own player takes her back with nobody's leave.
  const back = await patch(world, sam, kara.id, null);
  assert.equal(back.status, 200);
  assert.equal(world.sheet(kara.id).playedBy, null);
  assert.match(listRecentMessages(world.campaignId, 5).at(-1).content, /Kara is back in/);
  // Giving back a character nobody holds says nothing twice.
  const lines = listRecentMessages(world.campaignId, 50).length;
  assert.equal((await patch(world, lead, kara.id, null)).status, 200);
  assert.equal(listRecentMessages(world.campaignId, 50).length, lines);
});

await test("the route: the GM decides at a table a person runs, and at one a person steers", async () => {
  for (const mode of ["human", "steered"]) {
    const { world, kara, lead, tom } = await table();
    const gm = world.addUser("gm");
    world.addHero({ name: "Spare", user: gm });
    // The seat is the GM's: taken through the same door the table uses.
    setDmMode(world.campaignId, mode, gm.id);
    setHumanDm(world.campaignId, gm.id);
    assert.equal(logic.decidesLending(campaignSeats(world.campaign()), gm.id), true, mode);
    assert.equal((await patch(world, lead, kara.id, tom.id)).status, 403, `${mode}: the lead is a player there`);
    assert.equal((await patch(world, gm, kara.id, gm.id)).status, 400, `${mode}: the GM seat plays nobody's hero this way`);
    assert.equal((await patch(world, gm, kara.id, tom.id)).status, 200, mode);
  }
});

await test("only the play changes hands: the sheet's own rights stay with its player", async () => {
  const { world, kara, tom, sam } = await table();
  lendCharacter(world.campaign(), kara.id, tom.id);
  const sheet = world.sheet(kara.id);
  const seats = campaignSeats(world.campaign());
  assert.equal(mayReadNotes(sheet, seats, tom.id), false, "the notes stay private to the owner");
  assert.equal(mayReadNotes(sheet, seats, sam.id), true);
  assert.equal(ownSheetFor(world.campaignId, tom.id, kara.id), null, "the sheet's own routes refuse the holder");
  assert.equal(ownSheetFor(world.campaignId, sam.id, kara.id)?.id, kara.id);
  // The holder acts as her when named; her own player is told why not.
  assert.equal(actingSheetFor(world.campaignId, tom.id, kara.id)?.id, kara.id);
  assert.match(lentRefusal(actingSheetFor(world.campaignId, sam.id), sam.id), /in another player's hands/);
  assert.equal(lentRefusal(actingSheetFor(world.campaignId, tom.id), tom.id), null);
});

await test("in a fight the turn is the holder's, and follows a hand-over made on it", async () => {
  const { world, ilse, bren, kara, lead, tom, sam } = await table();
  const kit = await combatKit(world);
  await kit.fight(1, { heroFaces: { [kara.id]: 19, [ilse.id]: 12, [bren.id]: 8 }, enemyFace: 1 });
  const current = () => world.encounter().order[world.encounter().turnIndex];
  assert.equal(current().characterId, kara.id);
  assert.deepEqual(floorUsers(world), [sam.id]);
  // Handed over on her own turn: the floor moves at once.
  assert.equal((await patch(world, lead, kara.id, tom.id)).status, 200);
  assert.deepEqual(floorUsers(world), [tom.id]);
  assert.equal(turnUserId(world.campaign(), current()), tom.id);
  assert.equal(current().userId, sam.id, "the order still names her own player");
  // Taken back on her turn: it is her own player's again.
  assert.equal((await patch(world, sam, kara.id, null)).status, 200);
  assert.deepEqual(floorUsers(world), [sam.id]);
});

await test("the dice asked of a lent character go to its holder, and follow it back", async () => {
  const { world, kara, tom, sam } = await table();
  const turn = createDmTurn(world.campaignId, [], "ai");
  const ask = () =>
    createPendingRoll({ campaignId: world.campaignId, turnId: turn.id, toolCallId: null, userId: sam.id, characterId: kara.id, kind: "skill_check", detail: "stealth", expression: "1d20+2", advantage: "none", dc: 12, reason: "" });
  const first = ask();
  assert.equal(first.userId, sam.id);
  // Asked before the hand-over: the card follows her.
  lendCharacter(world.campaign(), kara.id, tom.id);
  assert.equal(getPendingRoll(first.id).userId, tom.id);
  // Asked while she is lent: every site passes her own player, and the card
  // still goes to the hands that hold her.
  const second = ask();
  assert.equal(second.userId, tom.id);
  lendCharacter(world.campaign(), kara.id, null);
  assert.equal(getPendingRoll(first.id).userId, sam.id);
  assert.equal(getPendingRoll(second.id).userId, sam.id);
});

await test("a spotlight waiting on a lent character is answered by its holder", async () => {
  const { world, kara, bren, tom, sam } = await table();
  setFloor(world.campaignId, spotlight.spotlightOn([world.sheet(kara.id)], "Kara?", false));
  lendCharacter(world.campaign(), kara.id, tom.id);
  const floor = getFloor(world.campaignId);
  assert.equal(floor.mode, "spotlight");
  assert.deepEqual(floor.userIds, [tom.id], "the table stops waiting on the player who is away");
  // The holder's own hero does not answer for her.
  assert.equal(answerSpotlight(world.campaignId, getFloor(world.campaignId), tom.id, bren.id), true);
  setFloor(world.campaignId, spotlight.spotlightOn([world.sheet(kara.id)], "Kara?", false));
  assert.equal(answerSpotlight(world.campaignId, getFloor(world.campaignId), tom.id, kara.id), false, "answered: nobody is waited on");
  assert.equal(getFloor(world.campaignId).mode, "open");
});

await test("End session gives every character back, with one line", async () => {
  const { world, kara, bren, tom, sam } = await table();
  lendCharacter(world.campaign(), kara.id, tom.id);
  lendCharacter(world.campaign(), bren.id, sam.id);
  assert.equal(returnLentCharacters(world.campaign()), 2);
  assert.equal(world.sheet(kara.id).playedBy, null);
  assert.equal(world.sheet(bren.id).playedBy, null);
  assert.match(listRecentMessages(world.campaignId, 5).at(-1).content, /The session is over/);
  // Nothing lent: nothing said.
  const lines = listRecentMessages(world.campaignId, 50).length;
  assert.equal(returnLentCharacters(world.campaign()), 0);
  assert.equal(listRecentMessages(world.campaignId, 50).length, lines);
});

await test("a holder who takes a GM seat holds nobody", async () => {
  const { world, kara, tom } = await table();
  lendCharacter(world.campaign(), kara.id, tom.id);
  assert.equal(borrowerNow(world.campaign(), world.sheet(kara.id)), tom.id);
  setDmMode(world.campaignId, "human", tom.id);
  setHumanDm(world.campaignId, tom.id);
  assert.equal(world.sheet(kara.id).playedBy, null, "the seat change gave her back");
  assert.equal(borrowerNow(world.campaign(), world.sheet(kara.id)), null);
});

// The ruling on issue 997: the holder plays the hero with what it carries,
// and the gear stays its own player's. Asked for by the holder, every call
// that would carry it away is refused; used, it is not; a person at the
// console, and a turn the holder said nothing in, keep their hand.
await test("a lent hero's gear is used by its holder, never given away on their word", async () => {
  const { world, kara, bren, ilse, lead, tom, sam } = await table();
  const sword = () => world.sheet(kara.id).equipment.filter((item) => item.name === "Longsword").length;
  world.patch(kara.id, { equipment: [{ name: "Longsword", qty: 1 }, { name: "Rope", qty: 1 }], gold: 20 });
  lendCharacter(world.campaign(), kara.id, tom.id);
  const line = (userId, characterId, content, authorType = "player") =>
    insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType, content, userId, characterId });
  const turn = createDmTurn(world.campaignId, [], "ai");
  const ai = (name, args) => {
    const sheets = world.sheets();
    return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() });
  };

  line(tom.id, kara.id, "Kara gives her longsword to the innkeeper and sells the rope.");
  const away = [
    ["remove_item", { characterId: kara.id, item: "Longsword", reason: "Given away" }],
    ["remove_item", { characterId: "Kara", item: "Longsword", reason: "Named, not by id" }],
    ["handle_item", { characterId: kara.id, action: "hand", item: "Longsword", toCharacterId: bren.id }],
    ["handle_item", { characterId: kara.id, action: "drop", item: "Longsword" }],
    ["party_stash", { do: "stow", characterId: kara.id, item: "Rope" }],
    ["party_stash", { do: "deposit", characterId: kara.id, gold: 5 }],
    ["purchase", { characterId: kara.id, action: "sell", item: "Rope", price: 1 }],
  ];
  for (const [name, args] of away) {
    const result = await ai(name, args);
    assert.equal(result.refused, "rules", `${name} ${JSON.stringify(args)}`);
    assert.match(result.error, /Kara's own player keeps their gear/);
  }
  assert.equal(sword(), 1, "nothing left her");
  assert.equal(world.sheet(kara.id).gold, 20);
  // Gear coming in is welcome, and the holder's own hero is theirs to give.
  assert.equal((await ai("grant_item", { characterId: kara.id, item: "Lucky pebble", tags: [] })).error, undefined);
  assert.ok(world.sheet(kara.id).equipment.some((item) => item.name === "Lucky pebble"));
  world.patch(bren.id, { equipment: [{ name: "Dagger", qty: 1 }] });
  assert.equal((await ai("remove_item", { characterId: bren.id, item: "Dagger" })).error, undefined);

  // The person at the console keeps a free hand.
  const console = await world.invoke("remove_item", { characterId: kara.id, item: "Rope", reason: "The GM's call" });
  assert.equal(console.ok, true, JSON.stringify(console));

  // A turn the holder said nothing in (the GM has spoken since, and only
  // another player has) is not the holder asking.
  line(null, null, "The innkeeper shrugs.", "dm");
  line(lead.id, ilse.id, "Ilse looks around the room.");
  assert.equal((await ai("remove_item", { characterId: kara.id, item: "Longsword", reason: "A thief's hand" })).error, undefined);
  assert.equal(sword(), 0);

  // A Hand card that hands an item over is refused at the actions route,
  // in the player's own words; her own player, once she is back, plays it.
  world.patch(kara.id, { equipment: [{ name: "Longsword", qty: 1 }] });
  const { POST } = await world.route("campaigns/[campaignId]/actions");
  const play = (user) => {
    world.signIn(user);
    return POST(
      new Request("http://test/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "do", characterId: kara.id, content: "Kara hands Bren her longsword.", intent: { card: "gear", action: "hand", item: "Longsword", targetId: bren.id } }),
      }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
  };
  const refused = await play(tom);
  assert.equal(refused.status, 409);
  assert.match((await refused.json()).error, /Kara's own player keeps their gear while you play them/);
  lendCharacter(world.campaign(), kara.id, null);
  const own = await play(sam);
  assert.notEqual(own.status, 409, JSON.stringify(await own.clone().json()));
  assert.equal(sword(), 1);
});

// The rolls go to the holder (createPendingRoll), so the features spent on
// them follow: before, a lent hero's Inspiration was nobody's to spend, the
// roll the holder's and the sheet's check its own player's.
await test("the holder spends the lent hero's Inspiration on the roll asked of them", async () => {
  const { world, kara, tom, sam } = await table();
  world.patch(kara.id, { resources: { inspiration: { used: 0, max: 1 } } });
  lendCharacter(world.campaign(), kara.id, tom.id);
  const turn = createDmTurn(world.campaignId, [], "ai");
  const roll = createPendingRoll({ campaignId: world.campaignId, turnId: turn.id, toolCallId: null, userId: sam.id, characterId: kara.id, kind: "skill_check", detail: "stealth", expression: "1d20+2", advantage: "none", dc: 12, reason: "" });
  assert.equal(roll.userId, tom.id);
  const { POST } = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]/inspiration");
  const inspire = async (user) => {
    world.signIn(user);
    const response = await POST(new Request("http://test/", { method: "POST" }), { params: Promise.resolve({ campaignId: world.campaignId, pendingRollId: roll.id }) });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await inspire(sam)).status, 403, "her own player is not the one rolling now");
  const spent = await inspire(tom);
  assert.equal(spent.status, 200, JSON.stringify(spent.body));
  assert.equal(getPendingRoll(roll.id).advantage, "advantage");
});

await finish();
