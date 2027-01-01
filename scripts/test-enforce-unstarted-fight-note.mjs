// A fight the story started on a turn's last reply, with no encounter behind
// it, is told to the GM on the next turn (play-test 2026-12-19, Qwen3.6-35B).
//
// The turn sends a reply back once when its prose starts a fight with no
// start_encounter (engine-boundary.ts fakeEncounterPrompt), but only while a
// call with tools is left. Across three play-test campaigns the fights that
// stayed in the prose alone were told on the turn's last reply: after the
// calls of the turn (an item taken, a scene ended), or after a
// start_encounter the engine refused as too deadly. Goblins "charged" and
// threw axes that rolled no die, and the next turn attacked "goblin-1", an
// enemy that never existed. The end-of-turn read of the narration that
// stands now looks for that fight, and the GM reads a note on the next turn:
// start it with start_encounter, or leave the foes out. A model sent back
// for the fight that answered nobody attacked has ruled, and a fight that is
// running needs nothing.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-unstarted-fight-note");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const { listActiveFacts } = await import("../src/lib/db/facts.ts");

const bran = world.addHero({ name: "Bran", class: "fighter", level: 3, maxHp: 40 });
const FIGHT = "The silence does not last. The two other goblins by the fire stare at Bran; one draws a short sword and the other hurls a crude axe at him. What does Bran do?";
const ATTACK = { kind: "fight_start", quote: "the other hurls a crude axe at him" };
const CAMP = "Past the palisade the whole camp wakes at once: a dozen goblins grab spears and clubs and rush at Bran, shrieking.";
const RUSH = { kind: "fight_start", quote: "a dozen goblins grab spears and clubs and rush at Bran" };
const CAMP_AGAIN = "Spears and clubs in hand, the dozen goblins of the camp swarm toward Bran from every tent.";
const SWARM = { kind: "fight_start", quote: "the dozen goblins of the camp swarm toward Bran" };
const notes = () => listActiveFacts(world.campaignId).filter((fact) => /^unstarted fight/i.test(fact.subject));
const prompt = () => model.requests.flatMap((request) => request.messages ?? []).map((entry) => String(entry.content ?? "")).join("\n");

async function turn(line, entries, claims = []) {
  model.claims(claims);
  model.script(entries);
  const message = await model.turn(world, line, bran.id, bran.userId);
  await settleQueue(world.campaignId);
  return message;
}

await test("A fight told on the last reply, after the turn's calls, is a note the GM reads next turn, and it lasts that turn", async () => {
  const message = await turn(
    "I take the dead goblin's pouch, his knife and his torch.",
    [
      reply({ calls: [call("grant_item", { characterId: bran.id, items: [{ item: "Pouch", srdName: "Pouch" }] })] }),
      reply({ calls: [call("grant_item", { characterId: bran.id, items: [{ item: "Dagger", srdName: "Dagger" }] })] }),
      reply({ calls: [call("grant_item", { characterId: bran.id, items: [{ item: "Torch", srdName: "Torch" }] })] }),
      reply({ text: FIGHT }),
    ],
    [[ATTACK], [ATTACK], [ATTACK]],
  );
  assert.match(message?.content ?? "", /crude axe/);
  assert.equal(world.encounter(), null);
  assert.equal(notes().length, 1, "the GM was told nothing of the fight");
  assert.match(notes()[0].fact, /start_encounter/);
  assert.match(notes()[0].fact, /crude axe/);
  assert.ok(notes()[0].fact.length <= 300);
  // A reader that read a fight into a threat costs nothing: the way out
  // starts nothing and keeps the foes where the story left them.
  assert.match(notes()[0].fact, /if nobody attacks after all, start nothing and tell no blow\.$/);
  assert.doesNotMatch(notes()[0].fact, /leave them out/);
  await turn("I raise my shield.", [reply({ text: "Bran raises his shield as the goblins hesitate." })]);
  assert.match(prompt(), /GM-only facts[^]*unstarted fight: Your last narration started a fight \("the other hurls a crude axe at him"\)/, "the next turn's prompt carries the note");
  assert.equal(notes().length, 0, "the note lasts the one turn it was written for");
});

await test("A fight told again after start_encounter was refused is a note too", async () => {
  const deadly = call("start_encounter", { enemies: [{ monster: "goblin", count: 8 }], summary: "The whole camp" });
  await turn(
    "I walk into the goblin camp.",
    [
      reply({ text: CAMP }),
      reply({ calls: [deadly] }),
      reply({ calls: [call("start_encounter", { enemies: [{ monster: "goblin", count: 7 }], summary: "The whole camp" })] }),
      reply({ text: CAMP_AGAIN }),
    ],
    [[RUSH], [SWARM], [SWARM], [SWARM]],
  );
  assert.ok(model.requests.some((request) => request.messages.some((entry) => entry.role === "user" && String(entry.content).includes("reads as a fight starting"))), "the reply was sent back for its fight");
  assert.equal(world.encounter(), null, "the fight was refused");
  assert.equal(notes().length, 1, "the foes the story kept were never told to the GM");
  await turn("I back away slowly.", [reply({ text: "Bran backs away into the dark." })]);
  assert.equal(notes().length, 0);
});

await test("A model sent back for its fight that tells nobody attacked has ruled, and a running fight needs no note", async () => {
  const calm = "The goblins by the fire glare at Bran and mutter, but none of them moves.";
  const axe = "By the fire a goblin snarls and flings a hatchet at Bran's head.";
  await turn("I greet the goblins.", [reply({ text: axe }), reply({ text: calm })], [[{ kind: "fight_start", quote: "flings a hatchet at Bran's head" }]]);
  assert.equal(notes().length, 0, "a fight the narrator took back is no note");
  await turn(
    "I charge the goblin.",
    [reply({ calls: [call("start_encounter", { enemies: [{ monster: "goblin", count: 1 }], summary: "A goblin by the fire" })] }), reply({ text: "The goblin leaps up from the fire and slashes at Bran." })],
    [[{ kind: "fight_start", quote: "slashes at Bran" }], [{ kind: "fight_start", quote: "slashes at Bran" }]],
  );
  assert.ok(world.encounter(), "the fight opened");
  assert.equal(notes().length, 0, "a fight on the board is no note");
  await world.invoke("end_encounter", { outcome: "victory" });
});

// The fight a turn ran and ended is no fight left unstarted. Its blows were
// told while it ran, in a passage read then for the fight's own kinds; with
// the fight over that passage was read a second time for a fight starting,
// and "the goblin lunges at Bran" left a note that sent the next turn to
// start the fight the party had just won.
await test("A fight that ran and ended this turn is read for no fight starting, and leaves no note", async () => {
  await world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 1 }], summary: "A goblin by the fire" });
  assert.ok(world.encounter(), "the fight opened");
  const lunge = "The goblin lunges at Bran with its rusty blade, then throws the blade down and runs.";
  const after = "Bran watches it vanish between the tents, and the camp falls quiet again.";
  const started = { for: "lunges at Bran", claims: [{ kind: "fight_start", quote: "The goblin lunges at Bran with its rusty blade" }] };
  await turn("I let it go.", [reply({ text: lunge, calls: [call("end_encounter", { outcome: "enemies_fled" })] }), reply({ text: after })], [started, started, started]);
  assert.equal(world.encounter(), null, "the fight ended");
  const asked = model.readerRequests.filter((request) => {
    const text = request.messages.map((entry) => String(entry.content ?? "")).join("\n");
    // The passage asked about comes last; what was told before it is shown
    // above it, and no claim may quote that.
    return text.slice(text.lastIndexOf("<<<")).includes("lunges at Bran") && /Ask: [^\n]*fight_start/.test(text);
  });
  assert.equal(asked.length, 0, "the passage told in the fight was read again for a fight starting");
  assert.equal(notes().length, 0, "the fight the turn ended left a note to start it");
});

// The lead who reads goblins attacking with no board opens the fight from
// the console. The note was written before that: read in the fight it asks
// for, it said no foe existed and sent the narrator to start_encounter.
await test("A note whose fight was opened from the console since is not read in that fight", async () => {
  const CLEAVER = { kind: "fight_start", quote: "swings a cleaver at Bran's neck" };
  await turn(
    "I pocket the goblin's dice, his flint and his whetstone.",
    [
      reply({ calls: [call("grant_item", { characterId: bran.id, items: [{ item: "Dice set", srdName: "Dice set" }] })] }),
      reply({ calls: [call("grant_item", { characterId: bran.id, items: [{ item: "Tinderbox", srdName: "Tinderbox" }] })] }),
      reply({ calls: [call("grant_item", { characterId: bran.id, items: [{ item: "Whetstone", srdName: "Whetstone" }] })] }),
      reply({ text: "The tent flap tears open: a goblin bursts out and swings a cleaver at Bran's neck. What does Bran do?" }),
    ],
    [[CLEAVER], [CLEAVER], [CLEAVER]],
  );
  assert.equal(notes().length, 1, "the fight the last reply told left no note");
  await world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 2 }], summary: "Two goblins by the fire" });
  assert.ok(world.encounter(), "the fight opened from the console");
  await turn("I raise my shield.", [reply({ text: "Bran sets his shield as the two goblins circle him." })]);
  assert.doesNotMatch(prompt(), /unstarted fight:/i, "the narrator was told no foe exists, in the fight");
  assert.equal(notes().length, 0, "the note outlived its turn");
  await world.invoke("end_encounter", { outcome: "victory" });
});

model.close();
await finish();
