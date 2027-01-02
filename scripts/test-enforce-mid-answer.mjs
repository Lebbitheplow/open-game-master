// Issue 1103: an action sent while the GM is answering the one before it. The
// server takes it at once (POST /actions answers 202) and one follow-up turn
// is owed for it (loop.ts requestDmTurn), so nothing a player sends while
// the GM works may be lost. Two ways it was:
//
// - A line posted while the turn was still being set up (the read of the
//   players' words for a parting, the story window, the lore search) was in
//   neither the transcript the turn had read nor below its narration, so the
//   follow-up turn found the GM's message last and answered nothing.
// - In a fight, the reply under way ended the player's turn with a call of
//   its own, never having read the second move, and the fight moved on.
//
// Each test sends the way the actions route does: the narration's place is
// claimed, the line is stored, a turn is asked for.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call, fakeModel, held, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-mid-answer");
const world = await openWorld({ campaign: { maxPlayers: 8 }, gameSettings: { ttsEnabled: false, narrationGuard: true } });
const kit = await combatKit(world);
const model = await fakeModel();
model.pointAt(world);
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { claimNarrationSeq } = await import("../src/lib/dm/narration-slot.ts");
const { requestDmTurn } = await import("../src/lib/dm/loop.ts");

const hero = (name) =>
  world.addHero({
    name,
    class: "fighter",
    level: 3,
    abilities: { str: 16, dex: 12 },
    proficiencies: TRAINED,
    equipment: [{ name: "Longsword", qty: 1, equipped: true }],
    maxHp: 60,
  });
const avery = hero("Avery");
const kara = hero("Kara");

// What POST /actions does with a line it accepts.
function send(sheet, content, extra = {}) {
  claimNarrationSeq(world.campaignId);
  const message = insertCampaignMessage({
    campaignId: world.campaignId,
    seq: allocateSeq(world.campaignId),
    authorType: "player",
    userId: sheet.userId,
    characterId: sheet.id,
    content,
    ...extra,
  });
  requestDmTurn(world.campaignId);
  return message;
}

// Every prompt the model was sent that carries these words.
const promptsWith = (words) => model.requests.filter((request) => JSON.stringify(request.messages).includes(words));

const current = () => {
  const encounter = world.encounter();
  const entry = encounter?.orderReady ? encounter.order[encounter.turnIndex] : null;
  return entry?.kind === "pc" ? entry.characterId : null;
};

await test("A line sent while the turn is still being set up is answered", async () => {
  await kit.endFight();
  model.claims([]);
  model.script([reply({ text: "Avery leans over the well. Cold air rises from the dark." }), reply({ text: "Kara's rope holds, and the knot is sound." })]);
  const opening = model.holdParting();
  send(avery, "I walk to the well alone and look down into it.");
  // The turn has read the transcript and waits on the parting read, which only
  // a post that speaks of parting asks for (parting-words.ts).
  await opening.reached;
  const late = send(kara, "I test the rope tied to the well's crank.");
  opening.release();
  await settleQueue(world.campaignId);
  assert.ok(promptsWith("I test the rope").length > 0, "no prompt ever carried the line sent while the turn was being set up");
  const transcript = listRecentMessages(world.campaignId, 10).filter((message) => message.authorType !== "system");
  const after = transcript.filter((message) => message.seq > late.seq);
  assert.ok(after.some((message) => message.authorType === "dm"), `nothing was said after the line: ${JSON.stringify(transcript.map((message) => [message.seq, message.authorType, message.content.slice(0, 40)]))}`);
});

await test("In a fight, the reply under way does not end the turn of a player who sent another move meanwhile", async () => {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [avery.id]: 20, [kara.id]: 15 } });
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { maxHp: 400 });
  kit.place(avery.id, 5, 5);
  kit.place(kara.id, 5, 8);
  kit.place(goblin.id, 6, 5);
  kit.giveTurn(avery.id);
  world.dice(15, 4);
  const slow = held(reply({ calls: [call("pc_attack", { characterId: avery.id, targetEnemyId: goblin.id, weapon: "Longsword" })] }));
  const ending = call("end_turn", { characterId: avery.id });
  model.claims([]);
  model.script([
    slow.entry,
    reply({ calls: [ending] }),
    reply({ text: "Avery's longsword bites into the goblin's shoulder." }),
    reply({ text: "Avery draws a breath and steadies." }),
  ]);
  send(avery, "I attack the goblin with my Longsword.");
  for (let waited = 0; waited < 400 && model.served() < 1; waited += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(model.served(), 1, "the turn never reached the model");
  // The GM is answering the attack when Avery's player sends the next move.
  send(avery, "I use my Second Wind.");
  slow.release();
  await settleQueue(world.campaignId);
  world.clearDice();
  const result = model.requests.flatMap((request) => model.results(request)).find((entry) => entry.id === ending.id)?.result;
  assert.equal(current(), avery.id, `a move the reply never read was lost with the turn: end_turn answered ${JSON.stringify(result)}`);
  assert.ok(promptsWith("Second Wind").length > 0, "no prompt ever carried the second move");
});

// The fight as the two tests below find it: Avery's turn, Kara next, one
// sturdy goblin last, and Avery's attack on its way to a model that is slow.
async function attackUnderWay(entries, claims = [], playerLine = "I attack the goblin with my Longsword.") {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [avery.id]: 20, [kara.id]: 15 } });
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { maxHp: 400 });
  kit.place(avery.id, 5, 5);
  kit.place(kara.id, 5, 8);
  kit.place(goblin.id, 6, 5);
  kit.giveTurn(avery.id);
  world.dice(15, 4);
  const slow = held(reply({ calls: [call("pc_attack", { characterId: avery.id, targetEnemyId: goblin.id, weapon: "Longsword" })] }));
  model.claims(claims);
  model.script([slow.entry, ...entries]);
  send(avery, playerLine);
  for (let waited = 0; waited < 400 && model.served() < 1; waited += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(model.served(), 1, "the turn never reached the model");
  return slow;
}

await test("Nor does its narration, handing the turn on, end that turn", async () => {
  const handsOn = "Avery's longsword bites into the goblin's shoulder. It is now Kara's turn.";
  const slow = await attackUnderWay(
    [reply({ text: handsOn }), reply({ text: "Avery draws a breath and steadies." })],
    [{ for: "It is now Kara's turn.", claims: [{ kind: "turn_over", quote: "It is now Kara's turn." }] }],
  );
  send(avery, "I use my Second Wind.");
  slow.release();
  await settleQueue(world.campaignId);
  world.clearDice();
  assert.equal(current(), avery.id, "a narration that never read the second move handed its player's turn on");
});

await test("A word said in character while the GM answers keeps no turn open", async () => {
  const slow = await attackUnderWay([reply({ calls: [call("end_turn", { characterId: avery.id })] }), reply({ text: "Avery's longsword bites, and Avery falls back a step." })], [], "I attack the goblin with my Longsword. I end my turn.");
  send(avery, '"Have at you!"');
  slow.release();
  await settleQueue(world.campaignId);
  world.clearDice();
  assert.equal(current(), kara.id, "a line that was only speech held the turn the reply ended");
});

await kit.endFight();
model.close();
world.close();
finish();
