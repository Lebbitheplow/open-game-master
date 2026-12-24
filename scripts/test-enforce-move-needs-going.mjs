// A search is not a trip (play test r32: "Ich durchsuche das Lager" had the
// AI call move_party). The AI's move_party needs a line that states going or
// arriving; while every line since the GM spoke only asks, looks or searches
// it is refused with a retry that says to describe what is here. The lead's
// direction, a person at the console and the engine's own calls move as before.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, fakeModel } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-move-needs-going");
const { statesNoGoing } = await import("../src/lib/dm/player-word-logic.ts");
const lines = (...texts) => texts.map((content) => ({ content, card: null }));

await test("English: a search, a look or a count states no going; a trip, a question about going or a mixed line does.", () => {
  for (const line of ["I search the camp.", "We rummage through the tents.", "I look at the hole.", "I count my gold."]) {
    assert.equal(statesNoGoing(lines(line)), true, line);
  }
  for (const line of ["We head to the inn.", "I search the camp and then we walk to the inn.", "Can we go in?", "I open the door.", "Let's go."]) {
    assert.equal(statesNoGoing(lines(line)), false, line);
  }
  assert.equal(statesNoGoing([]), false);
  assert.equal(statesNoGoing([{ content: "I search the camp.", card: "attack" }]), false);
});

const MOVE = { name: "Der Wald", visionClear: false, layoutDescription: "Ein dichter Wald." };

async function table(language) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: language } });
  const ai = await aiEngine(world);
  const brom = world.addHero({ name: "Brom", class: "fighter", level: 3, maxHp: 30 });
  return { world, ai, brom, refusal: (out) => (out.ok === false ? String(out.error) : typeof out.result?.error === "string" ? out.result.error : null) };
}

await test("English: move_party after a search line is refused; after a going line it moves.", async () => {
  const model = await fakeModel();
  const { world, ai, brom, refusal } = await table("english");
  model.pointAt(world);
  world.say("dm", "Das Lager ist verlassen.");
  world.say("player", "I search the camp.", brom);
  ai.fresh();
  const held = await ai.invoke("move_party", MOVE);
  assert.match(refusal(held) ?? "", /move only when a player says they go/, JSON.stringify(held));
  assert.equal(held.result?.retry ?? held.retry, true);
  world.say("dm", "Das Lager ist verlassen.");
  world.say("player", "We head into the forest.", brom);
  ai.fresh();
  const moved = await ai.invoke("move_party", MOVE);
  assert.equal(refusal(moved), null, JSON.stringify(moved));
  world.close();
});

await test("German: the reader's moves=false refuses, moves=true or no reading moves, and the lead's direction moves.", async () => {
  const model = await fakeModel();
  const { world, ai, brom, refusal } = await table("german");
  model.pointAt(world);
  world.say("dm", "Das Lager ist verlassen.");
  world.say("player", "Ich durchsuche das Lager.", brom);
  ai.fresh();
  model.words([{ acts: true, holds: false, looks: false, moves: false }]);
  const held = await ai.invoke("move_party", MOVE);
  assert.match(refusal(held) ?? "", /move only when a player says they go/, JSON.stringify(held));
  world.say("dm", "Das Lager ist verlassen.");
  world.say("player", "Wir gehen in den Wald.", brom);
  ai.fresh();
  model.words([{ acts: true, holds: false, looks: false, moves: true }]);
  assert.equal(refusal(await ai.invoke("move_party", MOVE)), null);
  world.say("dm", "Das Lager ist verlassen.");
  world.say("player", "Wir sehen uns um.", brom);
  ai.fresh();
  model.words([{ acts: false, holds: false }]);
  assert.equal(refusal(await ai.invoke("move_party", MOVE)), null, "an unknown reading allows the move");
  world.close();
});

await finish();
