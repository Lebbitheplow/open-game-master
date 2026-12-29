// What a reply tells beside its calls is held to what those calls did (audit
// 2026-12-06, findings A1 and A2).
//
// A1. Prose written beside a call was already on the table when the call was
// refused or did nothing: "Hilda helps you buckle the plate armor on" beside a
// purchase refused for 5 gp against 1,500, "wake at dawn fully restored"
// beside a second long rest inside a day, which restores nobody. The text
// beside a roll has waited for the dice since issue #531; this text did not.
//   - beside a call the engine was asked to carry out and answered with an
//     error, and beside a purchase, a rest, a journey or a stretch of time
//     (whose result the prose could not know), the reply's prose is held back,
//     the draft is emptied of it, and the result says the table saw none of
//     it, so the telling that follows is the one the table reads;
//   - a look-up or a piece of bookkeeping that fails (recall_story with no
//     chapter to recall) takes nothing back: the prose did not hang on it;
//   - that telling is the call the turn makes anyway: no model call is added;
//   - when nothing is told after it, the held prose is the turn's story.
// Whole DM turns against the scripted fake model (scripts/lib/enforce-narrator.mjs).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-told-beside-calls");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const { subscribe } = await import("../src/lib/events.ts");

const bram = world.addHero({ name: "Bram", class: "fighter", level: 3, abilities: { str: 16, dex: 12 }, proficiencies: TRAINED, gold: 5, equipment: [{ name: "Longsword", qty: 1 }] });

const model = await fakeModel();
model.pointAt(world);

const UNSEEN = /seen nothing you wrote beside this call/;
const answer = (request, sent) => model.results(request).find((entry) => entry.id === sent.id)?.result;
const carries = (name) => world.sheet(bram.id).equipment.some((line) => line.name === name);

// The draft a client holds once the turn is over: a delta appends, a reset replaces.
async function watch(run) {
  const events = [];
  const stop = subscribe(world.campaignId, (chunk) => {
    const type = /^event: (.+)$/m.exec(chunk)?.[1] ?? "";
    if (type === "dm_delta" || type === "dm_draft_reset") {
      events.push({ type, text: JSON.parse(/^data: (.+)$/m.exec(chunk)?.[1] ?? "{}").text });
    }
  });
  try {
    return { dm: await run(), events };
  } finally {
    stop();
  }
}

// ---- A1: prose beside a call that is refused or does nothing ----

await test("Prose beside a purchase the purse cannot pay is held back: the table reads the refusal's telling, the draft is emptied of the sale, and the result says the table saw none of it.", async () => {
  const bought = "Hilda weighs your coin, nods, and helps you buckle the plate armor on. It fits as if made for you.";
  const refusedTelling = 'Hilda folds her arms. "Fifteen hundred gold, and not a copper less."';
  const buy = call("purchase", { characterId: bram.id, action: "buy", items: [{ item: "Plate" }], reason: "bought from Hilda" });
  model.script([reply({ text: bought, calls: [buy] }), reply({ text: refusedTelling })]);
  model.claims([]);
  model.items([]);
  const { dm, events } = await watch(() => model.turn(world, "I buy the plate armor from Hilda.", bram.id, bram.userId));
  assert.equal(carries("Plate"), false);
  assert.equal(world.sheet(bram.id).gold, 5);
  const told = answer(model.requests[1], buy);
  assert.ok(typeof told?.error === "string", `the purchase was not refused: ${JSON.stringify(told)}`);
  assert.match(String(told.table ?? ""), UNSEEN, `the refusal did not say the table saw none of the prose: ${JSON.stringify(told)}`);
  assert.ok(dm?.content.includes("Fifteen hundred gold"), `the telling after the refusal is missing: ${dm?.content}`);
  assert.ok(!dm?.content.includes("buckle the plate armor on"), `the sale that never happened reached the table: ${dm?.content}`);
  const resetAt = events.findIndex((event) => event.type === "dm_draft_reset");
  assert.ok(resetAt >= 0, "the streamed sale was never taken out of the draft");
  assert.match(events.slice(0, resetAt).map((event) => event.text ?? "").join(""), /buckle the plate armor on/, "the sale had streamed first");
  assert.doesNotMatch(events[resetAt].text ?? "", /buckle the plate armor on/);
  assert.equal(model.served(), 2, "holding the prose back cost a model call");
});

await test("Prose beside a second long rest inside a day, which restores nobody, is held back the same way.", async () => {
  await world.invoke("take_rest", { kind: "long" });
  world.patch(bram.id, { currentHp: 10 });
  const restored = "You sleep soundly behind the barred door and wake at dawn fully restored, every wound closed.";
  const rest = call("take_rest", { kind: "long", reason: "a night behind the barred door" });
  model.script([reply({ text: restored, calls: [rest] }), reply({ text: "Grey light creeps under the door, and Bram's ribs ache as they did last night." })]);
  model.claims([]);
  model.items([]);
  const dm = await model.turn(world, "We bar the door and sleep until dawn.", bram.id, bram.userId);
  // No long rest's full hit points; the hours are a short rest's, so a hit
  // die or two may have gone into the wound (arc run 2026-12-26, #28).
  assert.ok(world.sheet(bram.id).currentHp < world.sheet(bram.id).maxHp, "a second long rest inside a day restored every hit point");
  const told = answer(model.requests[1], rest);
  assert.match(String(told?.table ?? ""), UNSEEN, JSON.stringify(told).slice(0, 300));
  assert.ok(dm?.content.includes("ribs ache"), `the telling after the rest is missing: ${dm?.content}`);
  assert.ok(!dm?.content.includes("fully restored"), `a rest that restored nobody was told as restoring: ${dm?.content}`);
  assert.equal(model.served(), 2);
});

await test("Beside a stretch of time the prose waits for what the hours brought; when the model tells nothing after it, the held prose is the turn's story.", async () => {
  const waited = "You sit out the rain under the eaves of the chandlery, watching the gutters run.";
  const wait = call("pass_time", { amount: 1, unit: "hours", reason: "waiting out the rain" });
  model.script([reply({ text: waited, calls: [wait] }), reply({ text: "The rain thins to a drizzle, and the lamplighter starts down the lane." })]);
  model.claims([]);
  model.items([]);
  const told = await model.turn(world, "I wait out the rain.", bram.id, bram.userId);
  assert.match(String(answer(model.requests[1], wait)?.table ?? ""), UNSEEN);
  assert.ok(told?.content.includes("lamplighter") && !told.content.includes("gutters run"), `the table read: ${told?.content}`);

  const again = "You pull your hood up and watch the puddles spread across the cobbles for another hour.";
  model.script([reply({ text: again, calls: [call("pass_time", { amount: 1, unit: "hours", reason: "still raining" })] }), ...Array.from({ length: 8 }, () => reply({ text: "" }))]);
  model.claims([]);
  model.items([]);
  const kept = await model.turn(world, "I wait another hour.", bram.id, bram.userId);
  assert.ok(model.served() < 9, "the script ran out before the turn gave up asking");
  assert.ok(kept?.content.includes("puddles spread"), `nothing was told after it, and the held prose did not stand: ${kept?.content}`);
});

await test("Beside a call the engine refuses to carry out the prose is held back; beside a call that simply ran it stands.", async () => {
  const found = "Under the false bottom of the chest lies a silver key, and Bram pockets it.";
  // Sent with no item at all: a mistake in the call.
  const broken = call("grant_item", { characterId: bram.id, reason: "from the chest" });
  const grant = call("grant_item", { characterId: bram.id, items: [{ item: "Silver key", tags: [] }], reason: "from the chest" });
  model.script([reply({ text: found, calls: [broken] }), reply({ calls: [grant] }), reply({ text: "The key is cold and heavier than it looks." })]);
  model.claims([]);
  model.items([]);
  const dm = await model.turn(world, "I search the chest.", bram.id, bram.userId);
  const told = answer(model.requests[1], broken);
  assert.equal(told?.retry, true, JSON.stringify(told));
  assert.match(String(told.table ?? ""), UNSEEN);
  assert.ok(!dm?.content.includes("false bottom"), `the prose beside the refused call reached the table: ${dm?.content}`);
  assert.ok(dm?.content.includes("heavier than it looks"));

  const handed = "The chandler slides a stub of candle across the counter for your trouble.";
  const candle = call("grant_item", { characterId: bram.id, items: [{ item: "Candle" }], reason: "the chandler's thanks" });
  model.script([reply({ text: handed, calls: [candle] }), reply({ text: "She is already turning back to her ledgers." })]);
  model.claims([]);
  model.items([]);
  const stands = await model.turn(world, "I thank the chandler.", bram.id, bram.userId);
  assert.equal(answer(model.requests[1], candle)?.table, undefined, "a call that ran was told the table saw nothing");
  assert.ok(stands?.content.includes("stub of candle") && stands.content.includes("ledgers"), `the table read: ${stands?.content}`);
});

await test("A look into the story that finds nothing takes no prose back: what the reply told did not hang on it (issue 68's passage beside recall_story).", async () => {
  const told = "The chandler's shutters are closed for the night, and a single lamp burns in the loft above.";
  const look = call("recall_story", { query: "the chandler" });
  model.script([reply({ text: told, calls: [look] }), reply({ text: "A cat watches Bram from the sill." })]);
  model.claims([]);
  model.items([]);
  const dm = await model.turn(world, "I walk past the chandlery again.", bram.id, bram.userId);
  const answered = answer(model.requests[1], look);
  assert.ok(typeof answered?.error === "string", `the first chapter has nothing to recall, so the look should find nothing: ${JSON.stringify(answered)}`);
  assert.equal(answered.table, undefined, "a failed look was told the table saw nothing");
  assert.ok(dm?.content.includes("single lamp burns") && dm.content.includes("cat watches"), `the table read: ${dm?.content}`);
});

model.close();
world.close();
await finish();
