// End turn waits while the hero's own move is still with the GM
// (src/lib/dm/own-line-waits-logic.ts). In the arc run of 2026-12-26 a
// Fire Bolt card landed while the GM's turn was telling the table whose turn
// it was; the player ended the turn while the next reply was reading the
// card, the server took it, and both attacks came back "not her turn". The
// rule is asked of the stored messages by the route and of the ones on
// screen by the buttons, so the pure half is tried on the run's own rows.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-end-turn-waits");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const { ownLineWaiting, endTurnAnsweringLine } = await import("../src/lib/dm/own-line-waits-logic.ts");
const { answeringCharacter } = await import("../src/app/campaigns/[campaignId]/TurnAnswering.tsx").catch(() => ({ answeringCharacter: null }));
const { endTurnRefusal, ownMoveWithGm } = await import("../src/lib/dm/encounter-tools.ts");
const { setDmStatus } = await import("../src/lib/dm/status.ts");
const { requestedTurns } = await import("../src/lib/dm/turn-requested.ts");
const messages = await import("../src/lib/db/messages.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");
const endTurn = await world.route("campaigns/[campaignId]/encounter/end-turn");

const ILVANE = "a7e780dd";
const TOBIN = "cdcdc1cb";
// The run's rows around the lost round, oldest first (seq 1294 to 1311).
const RUN = [
  { authorType: "dm", content: "Pip melts back behind the shelves and goes still. It is his move still, and it has not seen him." },
  { authorType: "system", content: "Pip Tansy ends their turn. It is now Ilvane Merrow's turn." },
  { authorType: "dm", content: "The gallery is Ilvane's turn. Her movement and her Magic Missile are hers to spend.\n\nWhat does Ilvane do?" },
  { authorType: "player", characterId: ILVANE, content: "Ilvane steadies her hand on the desk and puts a bolt of fire into the thing's cracked chest.", intent: { card: "spell", spell: "Fire Bolt" } },
];

await test("The run's Fire Bolt card, posted under the narration that opened her turn, is a move the GM has yet to answer.", () => {
  assert.equal(ownLineWaiting(RUN, ILVANE)?.intent.spell, "Fire Bolt");
  assert.equal(ownLineWaiting(RUN, TOBIN), null, "nobody else's turn is held by it");
});

await test("Once the narration that answers it lands, or the card is resolved or given back, nothing waits.", () => {
  const told = [...RUN, { authorType: "dm", content: "Ilvane's bolt of fire lands square." }];
  assert.equal(ownLineWaiting(told, ILVANE), null);
  const [, , , card] = RUN;
  assert.equal(ownLineWaiting([...RUN.slice(0, 3), { ...card, cardResolvedAt: "2026-12-26T17:12:00.000Z" }], ILVANE), null);
  assert.equal(ownLineWaiting([...RUN.slice(0, 3), { ...card, cardReturned: "The fight moved on before the GM answered it." }], ILVANE), null);
});

await test("Table talk, a reaction's card, a line only said aloud and a line said out of turn keep nothing open; a typed move does.", () => {
  const opening = RUN.slice(0, 3);
  const line = (extra) => [...opening, { authorType: "player", characterId: ILVANE, content: "x", ...extra }];
  assert.equal(ownLineWaiting(line({ content: "(ooc) @GM can I still move after this?" }), ILVANE), null);
  assert.equal(ownLineWaiting(line({ content: "Ilvane throws up a shield of force.", intent: { card: "reaction", spell: "Shield" } }), ILVANE), null);
  assert.equal(ownLineWaiting(line({ content: "\"Louder, lass! It hates that!\"" }), ILVANE), null);
  assert.equal(ownLineWaiting(line({ content: "\"Louder, lass! It hates that!\"", intent: { card: "reaction", aside: true } }), ILVANE), null);
  assert.ok(ownLineWaiting(line({ content: "Ilvane backs away to the dry flagstones." }), ILVANE));
  // The GM's own out-of-character answer under the card is not its answer.
  assert.ok(ownLineWaiting([...RUN, { authorType: "dm", content: "(ooc) Yes, she keeps her movement." }], ILVANE));
});

if (answeringCharacter) {
  await test("The buttons read the same rule from the screen: only on the acting hero, and only while the GM is busy.", () => {
    const fight = { orderReady: true, acting: { id: ILVANE, name: "Ilvane Merrow" } };
    assert.equal(answeringCharacter(RUN, "thinking", fight), ILVANE);
    assert.equal(answeringCharacter(RUN, "narrating", fight), ILVANE);
    assert.equal(answeringCharacter(RUN, "idle", fight), null, "nothing on its way: End turn is open");
    assert.equal(answeringCharacter(RUN, "thinking", { orderReady: true, acting: { id: TOBIN, name: "Tobin" } }), null);
    assert.equal(answeringCharacter(RUN, "thinking", null), null);
  });
}

const karaUser = world.addUser("kara");
const kara = world.addHero({ user: karaUser, name: "Kara", class: "fighter", level: 3 });
const tovUser = world.addUser("tov");
const tov = world.addHero({ user: tovUser, name: "Tov", class: "fighter", level: 3 });
const press = (user = karaUser) => {
  world.signIn(user);
  return call(endTurn, "POST", {}, { campaignId: world.campaignId });
};
const card = (sheet, content, intent) =>
  messages.insertCampaignMessage({ campaignId: world.campaignId, seq: campaigns.allocateSeq(world.campaignId), authorType: "player", userId: sheet.userId, characterId: sheet.id, content, intent });
const on = () => kit.current()?.characterId;

await test("The route refuses End turn while a reply is on its way for the hero's own card, in words that say why.", async () => {
  await kit.fight(1, { heroFaces: { [kara.id]: 19, [tov.id]: 12 } });
  kit.giveTurn(kara.id);
  world.say("dm", "It is Kara's turn. What does she do?");
  card(kara, "Kara brings her sword down on the goblin.", { card: "attack", weapon: "Longsword" });
  setDmStatus(world.campaignId, "thinking");
  assert.equal(ownMoveWithGm(world.campaignId, kara.id), true);
  const pressed = await press();
  assert.equal(pressed.status, 409, JSON.stringify(pressed.json));
  assert.equal(pressed.json.error, "The GM is still answering Kara's last move: end the turn once that is told.");
  assert.equal(endTurnRefusal(world.campaignId, karaUser.id), endTurnAnsweringLine("Kara"));
  assert.equal(on(), kara.id, "the pointer stays on Kara");
});

await test("A reply only owed, not yet begun, holds it too.", async () => {
  setDmStatus(world.campaignId, "idle");
  requestedTurns().add(world.campaignId);
  assert.equal((await press()).status, 409);
  requestedTurns().delete(world.campaignId);
});

await test("With no reply on its way (it failed, or a person runs the table) End turn is taken as before: nobody is locked in.", async () => {
  setDmStatus(world.campaignId, "idle");
  assert.equal(ownMoveWithGm(world.campaignId, kara.id), false);
  const pressed = await press();
  assert.equal(pressed.status, 200, JSON.stringify(pressed.json));
  assert.notEqual(on(), kara.id, "the turn passed");
});

await test("Once the narration that answers the card is told, End turn goes through while the GM is still busy with something else.", async () => {
  kit.giveTurn(kara.id);
  world.say("dm", "It is Kara's turn again.");
  card(kara, "Kara swings again.", { card: "attack", weapon: "Longsword" });
  world.say("dm", "Kara's blade bites deep.");
  setDmStatus(world.campaignId, "writing_chapter");
  assert.equal((await press()).status, 200);
  setDmStatus(world.campaignId, "idle");
});

await test("A line said aloud on their own turn does not hold their End turn.", async () => {
  kit.giveTurn(kara.id);
  world.say("dm", "It is Kara's turn once more.");
  card(kara, "\"Come on, then!\"", undefined);
  setDmStatus(world.campaignId, "thinking");
  assert.equal((await press()).status, 200);
  setDmStatus(world.campaignId, "idle");
});

await finish();
