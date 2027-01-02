// The story is held to where the record has each person (a player's report,
// 2027-01-02): a split party, one hero "teleported" to another town, and one
// companion in both places at the same hour.
//   - a hero or a companion of the other group told in this scene sends the
//     reply back once, and is cut if told again;
//   - a person of the story left hours away is sent back too; kept after being
//     told, or told arriving, they have come and the record follows;
//   - a letter's line moves nobody, and a name nobody elsewhere bears costs
//     nothing;
//   - an agent program in the GM's seat is refused with the same words, a
//     reroll's take and a continuation lose the sentence, and so does a
//     narration in a fight the hero has not joined;
//   - one half of a split party told into another town is sent back, and so is
//     a second arrival beside a move.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-presence");
const { getParty } = await import("../src/lib/db/party.ts");
const { getCurrentLocation, insertKnownLocation, listLocations } = await import("../src/lib/db/locations.ts");
const { getNpcByName, upsertNpc } = await import("../src/lib/db/npcs.ts");
const { recordWay } = await import("../src/lib/dm/ways.ts");
const { agentTurnFor, closeAgentTurn, readAgentNarration } = await import("../src/lib/dm/agent-turn.ts");
const { runRenarrate } = await import("../src/lib/dm/renarrate.ts");
const { runContinueScene } = await import("../src/lib/dm/continue-scene.ts");
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const model = await fakeModel();

// Kael and Mira at the Old Mill, Bram at the Docks; Sela in Greywater, eight
// hours off by the way the party went.
async function table({ split = true, guard = true } = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: guard } });
  model.pointAt(world);
  const [kael, mira, bram] = ["Kael", "Mira", "Bram"].map((name) => world.addHero({ name, class: "fighter", level: 3, maxHp: 30 }));
  const move = async (args) => {
    const out = await world.invoke("move_party", { visionClear: false, layoutDescription: "A plain place.", ...args });
    assert.equal(out.ok, true, out.error);
  };
  insertKnownLocation({ campaignId: world.campaignId, name: "Greywater" });
  await move({ name: "The Docks" });
  await move({ name: "The Old Mill", ...(split ? { characterIds: [kael.id, mira.id] } : {}) });
  const place = (name) => listLocations(world.campaignId).find((entry) => entry.name === name).id;
  recordWay(world.campaignId, { from: place("Greywater"), to: place("The Old Mill"), minutes: 480 });
  const sela = upsertNpc({ campaignId: world.campaignId, name: "Sela", role: "ferrywoman", location: "Greywater" });
  const say = (line) => model.turn(world, line, kael.id, kael.userId);
  const at = () => getNpcByName(world.campaignId, "Sela").location;
  return { world, kael, mira, bram, sela, say, at, here: () => getCurrentLocation(world.campaignId)?.name };
}

const present = (ref, quote, as = "here") => ({ kind: "present", ref, as, quote });
const correction = (index) => (model.requests[index]?.messages ?? []).map((message) => String(message.content ?? "")).findLast((content) => content.startsWith("[System]")) ?? "";
const readings = () => model.readerRequests.map((request) => String(request.messages?.at(-1)?.content ?? "")).filter((content) => content.startsWith("Ask:"));
const askedPresent = () => readings().filter((content) => /^Ask: [^\n]*\bpresent\b/.test(content));
const REST = "The wheel turns once in the dry race and stops. Dust hangs in the light from the broken door, and something small runs along the beam over your heads.";

await test("The reported turn: a hero who is at the docks told in the mill sends the reply back once, and the moment told without them stands.", async () => {
  const { bram, say } = await table();
  const wrong = "Bram leans on the millstone and grins at you.";
  model.script([reply({ text: `${REST} ${wrong}` }), reply({ text: `${REST} Mira leans on the millstone.` })]);
  model.claims([{ for: wrong, claims: [present(bram.id, "Bram leans on the millstone")] }]);
  const dm = await say("I look around the mill.");
  assert.match(askedPresent()[0] ?? "", /\nAbsent refs: "[^"]+" for Bram \(at The Docks\)/, readings().join("\n---\n"));
  assert.ok((askedPresent()[0] ?? "").endsWith(`\n${/Absent refs: "([^"]+)"/.exec(askedPresent()[0])[1]}, Bram: ${JSON.stringify(wrong)}`), "the sentence that names him stands beside the question");
  assert.match(correction(1), /Your narration has Bram in this scene \("Bram leans on the millstone"\), but the record has Bram at The Docks, and this scene is at The Old Mill/);
  assert.equal(model.served(), 2);
  assert.doesNotMatch(dm.content, /Bram/);
});

await test("Told there again, the sentence is cut: nothing but a move brings a hero across.", async () => {
  const { world, bram, say } = await table();
  const claims = [present(bram.id, "Bram walks in out of the rain", "comes")];
  model.script([reply({ text: `${REST} Bram walks in out of the rain.` }), reply({ text: `${REST} Then Bram walks in out of the rain.` })]);
  model.claims([1, 2, 3].map(() => ({ for: "Bram walks in", claims })));
  const dm = await say("I wait by the door.");
  assert.equal(model.served(), 2, "sent back once, not for ever");
  assert.doesNotMatch(dm.content, /Bram/);
  assert.match(dm.content, /The wheel turns once/);
  assert.deepEqual(getParty(world.campaignId).away.map((group) => group.ids), [[bram.id]], "the record still has them apart");
});

await test("A move that brings them is believed.", async () => {
  const { world, kael, mira, bram, say } = await table();
  const told = "Bram comes up the mill path and drops his pack.";
  model.script([reply({ calls: [call("move_party", { name: "The Old Mill", characterIds: [kael.id, mira.id, bram.id] })] }), reply({ text: `${REST} ${told}` })]);
  model.claims([{ for: told, claims: [present(bram.id, "Bram comes up the mill path", "comes")] }]);
  const dm = await say("We wait for Bram.");
  assert.match(dm.content, /Bram comes up the mill path/);
  assert.equal(model.served(), 2);
  assert.deepEqual(getParty(world.campaignId).away, []);
});

await test("Somebody the party left eight hours away is sent back, and one the storyteller keeps has come along.", async () => {
  const { sela, say, at } = await table({ split: false });
  const wrong = "Sela sits on the sill, mending a net.";
  const claims = [present(sela.id, "Sela sits on the sill")];
  model.script([reply({ text: `${REST} ${wrong}` }), reply({ text: `${REST} She came up with the grain cart: ${wrong}` })]);
  model.claims([1, 2, 3].map(() => ({ for: wrong, claims })));
  const dm = await say("I look around the mill.");
  assert.match(correction(1), /the record has Sela at Greywater, about 8 hours away by the way the party went, and this scene is at The Old Mill.*call set_npc with name "Sela" and location "The Old Mill"/);
  assert.equal(model.served(), 2);
  assert.match(dm.content, /Sela sits on the sill/, "a person of the story is the storyteller's to place");
  assert.equal(at(), "The Old Mill", "and the record follows");
});

await test("Somebody told arriving has come, with no correction.", async () => {
  const { sela, say, at } = await table({ split: false });
  const told = "The door bangs open and Sela strides in, soaked to the knee.";
  model.script([reply({ text: `${REST} ${told}` })]);
  model.claims([1, 2].map(() => ({ for: told, claims: [present(sela.id, "Sela strides in", "comes")] })));
  await say("I call out.");
  assert.equal(model.served(), 1);
  assert.equal(at(), "The Old Mill");
});

await test("A line read from a letter leaves its writer where they are.", async () => {
  const { sela, say, at } = await table({ split: false });
  const line = "Do not trust the miller";
  model.script([reply({ text: `${REST} You break the seal on Sela's letter. "${line}," it says.` })]);
  const speaks = { kind: "speaker", ref: sela.id, line, quote: line };
  model.claims([1, 2].map(() => ({ for: line, claims: [speaks] })));
  await say("I open the letter.");
  assert.equal(model.served(), 1);
  assert.ok(askedPresent().length, "the letter's writer is named, so the passage was read for them");
  assert.equal(at(), "Greywater");
});

await test("A scene that names nobody from elsewhere is read for nothing more, and with the outcome check off nobody is asked.", async () => {
  const quiet = await table();
  model.script([reply({ text: `${REST} Mira crouches by the grindstone.` })]);
  model.claims([]);
  await quiet.say("I look around the mill.");
  assert.equal(askedPresent().length, 0);
  assert.equal(readings().some((content) => content.includes("Absent refs")), false);
  const off = await table({ guard: false });
  model.script([reply({ text: `${REST} Bram leans on the millstone.` })]);
  model.claims([]);
  await off.say("I look around the mill.");
  assert.equal(askedPresent().length, 0);
});

await test("One half of a split party told into another town is sent back, as a whole party is.", async () => {
  const { say, here } = await table();
  const told = "By dusk you walk through the gates of Greywater.";
  model.script([reply({ text: `${REST} ${told}` }), reply({ text: `${REST} The road to the gates is long, and the light is going.` })]);
  model.claims([{ for: told, claims: [{ kind: "arrived", place: "Greywater", quote: "you walk through the gates of Greywater" }] }]);
  const dm = await say("I set off down the road.");
  assert.match(correction(1), /move_party/);
  assert.doesNotMatch(dm.content, /gates of Greywater/);
  assert.equal(here(), "The Old Mill");
});

await test("A move excuses its own arrival, and not one at yet another place.", async () => {
  const { say, here } = await table({ split: false });
  const told = "You reach the docks at noon, and by night you stand in Greywater.";
  model.script([
    reply({ calls: [call("move_party", { name: "The Docks" })] }),
    reply({ text: `${told} ${REST}` }),
    reply({ text: `You reach the docks at noon. ${REST}` }),
  ]);
  const claims = [{ kind: "arrived", place: "The Docks", quote: "You reach the docks at noon" }, { kind: "arrived", place: "Greywater", quote: "you stand in Greywater" }];
  model.claims([{ for: told, claims }]);
  const dm = await say("We go back to the docks.");
  assert.match(correction(2), /Greywater/);
  assert.doesNotMatch(dm.content, /Greywater/);
  assert.equal(here(), "The Docks");

  // And the move's own arrival alone is never sent back.
  model.script([reply({ calls: [call("move_party", { name: "The Old Mill" })] }), reply({ text: "You reach the old mill again, and the miller's cat is asleep on the step, one ear turned to the road." })]);
  model.claims([]);
  await say("Back to the mill.");
  assert.equal(model.served(), 2);
});

await test("An agent program in the GM's seat is told where they are, and what it keeps telling is settled the same way.", async () => {
  const { world, bram, sela, at } = await table();
  const wrong = "Bram leans on the millstone and grins at you.";
  model.claims([{ for: wrong, claims: [present(bram.id, "Bram leans on the millstone")] }]);
  const first = await readAgentNarration(world.campaign(), `${REST} ${wrong}`);
  assert.match(first.problem ?? "", /^Your narration has Bram in this scene \("Bram leans on the millstone"\), but the record has Bram at The Docks/);
  assert.doesNotMatch(first.problem, /\[System\]/);
  const again = `${REST} Still, ${wrong}`;
  model.claims([{ for: wrong, claims: [present(bram.id, "Bram leans on the millstone")] }]);
  const second = await readAgentNarration(world.campaign(), again);
  assert.equal(second.problem, null, "told once a turn, so a misread never stops the table");
  assert.doesNotMatch(second.text, /Bram/);
  assert.match(second.text, /The wheel turns once/);
  closeAgentTurn(world.campaignId);

  const line = "Do not trust the miller";
  const letter = `${REST} You break the seal on Sela's letter. "${line}," it says.`;
  model.claims([{ for: line, claims: [{ kind: "speaker", ref: sela.id, line, quote: line }] }]);
  const read = await readAgentNarration(world.campaign(), letter);
  assert.equal(read.problem, null);
  assert.equal(read.text, letter);
  assert.deepEqual([...read.afar], [sela.id], "heard from afar, so the letter moves nobody");
  assert.equal(at(), "Greywater");
  closeAgentTurn(world.campaignId);
});

await test("An agent program that tells an arrival nothing made is sent to move_party once, and a move of its own is believed.", async () => {
  const { world } = await table({ split: false });
  const told = "By dusk you walk through the gates of Greywater.";
  const claims = [{ kind: "arrived", place: "Greywater", quote: "you walk through the gates of Greywater" }];
  model.claims([{ for: told, claims }]);
  assert.match((await readAgentNarration(world.campaign(), `${REST} ${told}`)).problem ?? "", /call move_party with the place's name \(Greywater\)/);
  model.claims([{ for: told, claims }]);
  assert.equal((await readAgentNarration(world.campaign(), `${told} ${REST}`)).problem, null);
  assert.ok(listActiveFacts(world.campaignId).some((fact) => /had the party reach Greywater/.test(fact.fact)), "the next passage is told of it");
  closeAgentTurn(world.campaignId);

  const turn = agentTurnFor(world.campaignId);
  const { recordAgentCall } = await import("../src/lib/dm/agent-turn.ts");
  recordAgentCall(turn.id, "move_party", { name: "The Docks" }, { ok: true });
  await world.invoke("move_party", { name: "The Docks", visionClear: false });
  model.claims([]);
  assert.equal((await readAgentNarration(world.campaign(), `You walk down to the docks as the lamps are lit. ${REST}`)).problem, null);
});

await test("A reroll's take and a continuation bring nobody: the sentence that has them there is cut.", async () => {
  const { world, bram, say } = await table();
  const WALK = "Mira paces the length of the loft, and the boards complain under every step she takes, and the dust comes down in long slow threads between the beams.";
  model.script([reply({ text: REST })]);
  model.claims([]);
  const dm = await say("I look around the mill.");
  const wrong = "Bram sits on the sill and whistles.";
  const claims = [present(bram.id, "Bram sits on the sill")];
  model.script([reply({ text: `${WALK} ${wrong}` })]);
  model.claims([{ for: wrong, claims }]);
  const take = await runRenarrate({ campaignId: world.campaignId, messageId: dm.id, guidance: "" });
  assert.equal(take.error, undefined, take.error);
  assert.match(take.message.content, /Mira paces the length/);
  assert.doesNotMatch(take.message.content, /Bram/);

  const more = "A rat noses along the wall and is gone. The light goes out of the doorway by inches, and somewhere below, the water finds a new way through the race.";
  const late = "Bram claps you on the back.";
  model.script([reply({ text: `${more} ${late}` })]);
  model.claims([{ for: late, claims: [present(bram.id, "Bram claps you on the back")] }]);
  const grown = await runContinueScene({ campaignId: world.campaignId, messageId: dm.id });
  assert.equal(grown.error, undefined, grown.error);
  assert.match(grown.message.content, /A rat noses along the wall/);
  assert.doesNotMatch(grown.message.content, /Bram/);
});

await test("In a fight, a hero who has not joined it is cut from the telling, with no call spent on it.", async () => {
  const { world, bram, say } = await table();
  const fight = await world.invoke("start_encounter", { enemies: [{ monster: "goblin", name: "Goblin" }] });
  assert.equal(fight.ok, true, fight.error);
  const wrong = "Bram bars the door with his shoulder.";
  const claims = [present(bram.id, "Bram bars the door with his shoulder")];
  const narrations = Array.from({ length: 6 }, () => reply({ text: `${REST} ${wrong}` }));
  model.script(narrations);
  model.claims(narrations.map(() => ({ for: wrong, claims })));
  const dm = await say("I circle left and keep my shield up.");
  assert.doesNotMatch(dm.content, /Bram/);
  assert.match(dm.content, /The wheel turns once/);
  assert.equal(model.requests.some((request) => (request.messages ?? []).some((message) => /Nobody is in two places/.test(String(message.content ?? "")))), false, "no correction in a fight");
});

model.close();
finish();
