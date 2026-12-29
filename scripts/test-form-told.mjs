// A Wild Shape is made when its player declares it, and never only told (arc
// run 2026-12-28, G90 and G92: refused a dire wolf, the story turned Wren into
// a wolf with no call, and kept her one for ten posts the sheet knew nothing
// of). The sentences are the run's own.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-form-told");
const { formAsked, formNamed, formTold } = await import("../src/lib/dm/form-told-logic.ts");
const { BEAST_FORMS, wildShapeForms } = await import("../src/lib/srd/beast-forms.ts");

const FORMS = BEAST_FORMS.map((form) => form.name);
const OPEN = new Set(wildShapeForms({ maxCr: 0.5, fly: false, swim: true }).map((form) => form.name));
const DRUIDS = [{ id: "wren", name: "Wren" }];
const told = (text) => formTold(text, DRUIDS, FORMS)?.form ?? null;
const asked = (...lines) => formAsked(lines, { feature: ["Wild Shape"], forms: FORMS, open: OPEN, language: "english" });

await test("The run's told transformations are caught, whoever else the passage is about.", () => {
  for (const line of [
    "Wren's wild shape is refused: a dire wolf is too big for a druid of her level. She drops instead into a wolf, a great grey hound of no great size, and pads down after Isk with her nose to the boot prints.",
    "Isk takes the lead, Wren's wolf-form a grey hound at his heel, and they move down that corridor in silence",
    "Wren pads the edge of the chamber on wolf paws, breathing in the cold.",
    "Wren folds down into the shape of a brown bear and shoulders the door aside.",
    "Wren becomes a wolf between one breath and the next.",
    "Wren folds her body into the shape of a wolf.",
    "Wren turns herself into a wolf.",
  ]) {
    assert.ok(told(line), line);
  }
  assert.equal(told("Wren folds down into the shape of a brown bear."), "Brown Bear");
});

await test("A shape left, wished for, refused, spoken of or worn by someone else is not one told.", () => {
  for (const line of [
    "Isk's eyes never leave the drover-shape.",
    "Wren stands up out of the wolf-shape beside the brazier.",
    "Wren dropped from wolf-shape beside the brazier.",
    "Wren could drop into a wolf here, if she wanted the scent.",
    "Wren does not turn into a wolf.",
    "Isk turns into the lane. A wolf howls.",
    "Wren turns to the wolf and holds out her hand.",
    "Wren steps back as the witch turns into a wolf.",
    "The witch turns into a wolf and Wren steps back.",
    "\"Wren turns into a wolf when she is cross,\" says Isk.",
    "Wren moves like a wolf through the reeds.",
    "Wren turns the goblin into a wolf.",
    "Wren lifts her staff and turns Isk into a giant ape.",
  ]) {
    assert.equal(told(line), null, line);
  }
});

await test("The player's own words name the shape: the feature and one beast within reach, and nothing that asks, refuses or leaves it open.", () => {
  assert.equal(asked("Wren drops into the shape of a wolf (Wild Shape: Wolf) and follows the heavy boots into the hidden tunnel by scent."), "Wolf");
  assert.equal(asked("I use Wild Shape to become a black bear."), "Black Bear");
  assert.equal(asked("Can I use Wild Shape to become a wolf?"), null);
  assert.equal(asked("I don't want to use Wild Shape for a wolf now."), null);
  assert.equal(asked("Wild Shape: wolf or black bear, whichever is quicker."), null);
  assert.equal(asked("Wild Shape: Dire Wolf!"), null);
  assert.equal(asked("The wolf looks at Wren. She waits."), null);
  // What waits for something is not done yet, and would cost a use.
  assert.equal(asked("If he comes at me I use Wild Shape into a wolf."), null);
  assert.equal(asked("I creep closer. Once we are inside I'll use Wild Shape to become a wolf."), null);
  assert.equal(formAsked(["Wenn er angreift, nutze ich Wild Shape: Wolf."], { feature: ["Wild Shape"], forms: FORMS, open: OPEN, language: "german" }), null);
  assert.equal(asked("I look round. I use Wild Shape. I become a wolf."), "Wolf");
  assert.equal(formNamed("a dire wolf", FORMS, "english"), "Dire Wolf");
});

const WREN = { name: "Wren", class: "druid", level: 5, maxHp: 38, currentHp: 38 };
const druid = async () => {
  const world = await openWorld();
  const wren = world.addHero(WREN);
  world.patch(wren.id, { resources: { wild_shape: { max: 2, used: 0 } } });
  const model = await fakeModel();
  await model.pointAt(world);
  return { world, wren, model, now: () => world.sheet(wren.id), end: () => { model.close(); world.close(); } };
};

await test("Declared outright, the form is on the sheet though the storyteller only told it: one use spent, the wolf's Armor Class and hit points.", async () => {
  const { world, wren, model, now, end } = await druid();
  model.script([reply({ text: "Wren drops onto four paws and noses along the wall." }), reply({ text: "The wolf that is Wren has the scent: three men, an hour gone." })]);
  await model.turn(world, "Wren drops into the shape of a wolf (Wild Shape: Wolf) and follows the heavy boots into the hidden tunnel by scent.", wren.id, wren.userId);
  assert.equal(now().wildShape?.form, "Wolf");
  assert.equal(now().resources.wild_shape.used, 1);
  end();
});

await test("The storyteller's own call for it is the only one made.", async () => {
  const { world, wren, model, now, end } = await druid();
  model.script([reply({ calls: [call("use_resource", { characterId: wren.id, resource: "Wild Shape", form: "wolf" })] }), reply({ text: "A wolf shakes out its coat." })]);
  await model.turn(world, "Wild Shape: Wolf. I follow the trail.", wren.id, wren.userId);
  assert.equal(now().wildShape?.form, "Wolf");
  assert.equal(now().resources.wild_shape.used, 1);
  end();
});

await test("Told into a wolf nobody made, the storyteller is sent back once and the players read the scene without it.", async () => {
  const { world, wren, model, now, end } = await druid();
  model.script([reply({ text: "She is no dire wolf. Wren drops instead into a wolf and pads after Isk." }), reply({ text: "The change does not come. Wren goes on two feet, lantern low, reading the boot prints." })]);
  await model.turn(world, "I follow the boot prints down the tunnel.", wren.id, wren.userId);
  assert.equal(now().wildShape ?? null, null);
  const orders = model.requests.flatMap((request) => request.messages).filter((message) => message.role === "user" && /no Wild Shape was made/.test(String(message.content)));
  assert.ok(orders.length > 0, "nothing sent it back");
  const shown = (await world.messages?.()) ?? (await import("../src/lib/db/messages.ts")).listRecentMessages(world.campaignId, 10);
  const last = shown.filter((message) => message.authorType === "dm").at(-1).content;
  assert.match(last, /on two feet/);
  assert.doesNotMatch(last, /into a wolf/);
  end();
});

finish();
