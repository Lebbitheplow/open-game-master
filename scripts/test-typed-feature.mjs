// A limited class feature used in plain words, with no card (arc run
// 2026-12-28): "I use Divine Sense" was answered and nothing was spent. The
// engine now spends it before the narrator is asked, as it does for a card.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-typed-feature");
const { typedFeature, wholeUse } = await import("../src/lib/dm/typed-feature-logic.ts");
const { resourceDef } = await import("../src/lib/srd/class-resources.ts");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);

const ode = world.addHero({
  name: "Ode Marrin",
  class: "paladin",
  level: 5,
  maxHp: 40,
  abilities: { cha: 16 },
  features: [{ name: "Divine Sense", description: "", source: "class", classId: "paladin" }],
  resources: { divine_sense: { max: 4, used: 0 } },
});
const bren = world.addHero({
  name: "Bren",
  class: "fighter",
  level: 5,
  maxHp: 44,
  features: [{ name: "Second Wind", description: "", source: "class", classId: "fighter" }],
  resources: { second_wind: { max: 1, used: 0 }, action_surge: { max: 1, used: 0 } },
});
const used = (hero, id) => world.sheet(hero.id).resources[id].used;

const counters = [
  { def: resourceDef("divine_sense"), names: ["Divine Sense", "Göttliches Gespür", "Sentido divino"] },
  { def: resourceDef("second_wind"), names: ["Second Wind", "Second souffle"] },
  { def: resourceDef("rage"), names: ["Rage"] },
];
const reads = (line, language = "english") => typedFeature(line, counters, ["Ode Marrin", "Ode"], language);

await test("A plain use of a feature is read from the player's own words.", () => {
  for (const line of [
    "I use Divine Sense",
    "I use my Divine Sense to read the hall. Do I feel anything?",
    "I kneel by the altar and use divine sense.",
    "Using Divine Sense, I look over the crowd.",
    "I'll call on my Divine Sense and see what stands behind the door.",
    "I would like to use Divine Sense on the chapel.",
    "Ode uses Divine Sense, one hand on the lamp.",
  ]) {
    assert.equal(reads(line), "divine_sense", line);
  }
  assert.equal(reads("I use Second Wind and step back from the ledge."), "second_wind");
  assert.equal(reads("I enter a rage!"), "rage");
  assert.equal(reads("Ich nutze Göttliches Gespür.", "german"), "divine_sense");
  assert.equal(reads("J'utilise Second souffle.", "french"), "second_wind");
  assert.equal(reads("Uso Sentido divino.", "spanish"), "divine_sense");
});

await test("A question, a condition, a refusal, a quote or someone else's use spends nothing.", () => {
  for (const line of [
    "Should I use Divine Sense?",
    "Can I use Divine Sense here?",
    "If the door opens I use Divine Sense.",
    "I don't use Divine Sense yet.",
    "I could use Divine Sense, but I wait.",
    "I ask Wren to use Divine Sense.",
    "Before I use Divine Sense I look around.",
    "\"I use Divine Sense when I must,\" I tell them.",
    "Wren uses Divine Sense.",
    "I used Divine Sense an hour ago.",
    "The king's rage fills the hall and I step back.",
    "I save my Divine Sense for later.",
    "I use Divine Sense and then I use Second Wind.",
    "I hold the door, and next turn I use Second Wind.",
    "I'll use Second Wind next round.",
    "I use Second Wind as soon as he steps back.",
    "I will use Divine Sense later, at the shrine.",
  ]) {
    assert.equal(reads(line), null, line);
  }
  assert.equal(reads("Ich nutze Göttliches Gespür nicht.", "german"), null);
  assert.equal(reads("Si la porte s'ouvre, j'utilise Second souffle.", "french"), null);
  assert.equal(reads("J'utilise Second souffle au prochain tour.", "french"), null);
  assert.equal(reads("Uso Sentido divino en el próximo turno.", "spanish"), null);
  assert.equal(reads("Nächste Runde nutze ich Göttliches Gespür.", "german"), null);
});

await test("Only a feature a bare use carries out whole is taken: a pool, a reaction, an option and a free casting stay the model's.", () => {
  for (const id of ["divine_sense", "second_wind", "rage", "action_surge"]) {
    assert.ok(wholeUse(resourceDef(id)), id);
  }
  for (const id of ["lay_on_hands", "channel_divinity", "ki", "sorcery_points", "bardic_inspiration", "luck_points", "free_cast_misty_step_long"]) {
    const def = resourceDef(id);
    assert.ok(!def || !wholeUse(def), id);
  }
});

await test("\"I use Divine Sense\" typed with no card spends one use before the narrator is asked, in one model call.", async () => {
  model.script([reply({ text: "The lamp's warmth thins, and something under the flags does not breathe." })]);
  await model.turn(world, "I use Divine Sense to read the hall.", ode.id, ode.userId);
  assert.equal(used(ode, "divine_sense"), 1);
  assert.equal(model.requests.length, 1, "one model call: the narration");
  const [request] = model.requests;
  const made = request.messages.flatMap((message) => (message.role === "assistant" ? (message.tool_calls ?? []) : []));
  assert.equal(made.length, 1, JSON.stringify(made));
  assert.equal(made[0].function.name, "use_resource");
  assert.match(request.messages.map((message) => (typeof message.content === "string" ? message.content : "")).join("\n"), /Their feature\. The engine has resolved it/);
});

await test("A model that calls the same feature again gets the first answer, and nothing more is spent.", async () => {
  model.script([
    reply({ calls: [call("use_resource", { characterId: ode.id, resource: "Divine Sense", reason: "She reaches out." })] }),
    reply({ text: "Nothing unholy stirs." }),
  ]);
  await model.turn(world, "I use Divine Sense again.", ode.id, ode.userId);
  assert.equal(used(ode, "divine_sense"), 2, "one use for one asking");
});

await test("Words that only ask or say when spend nothing; a spent feature is refused and told so.", async () => {
  model.script([reply({ text: "It would tell you what is near." })]);
  await model.turn(world, "Would Divine Sense tell me anything here?", ode.id, ode.userId);
  assert.equal(used(ode, "divine_sense"), 2);
  world.patch(bren.id, { currentHp: 20, resources: { second_wind: { max: 1, used: 1 }, action_surge: { max: 1, used: 0 } } });
  model.script([reply({ text: "Bren has nothing left to draw on." })]);
  await model.turn(world, "I use Second Wind.", bren.id, bren.userId);
  assert.equal(used(bren, "second_wind"), 1);
  const answers = model.requests.at(-1).messages.filter((message) => message.role === "tool").map((message) => JSON.parse(message.content));
  assert.ok(answers[0]?.error, JSON.stringify(answers));
});

model.close();
await finish();
