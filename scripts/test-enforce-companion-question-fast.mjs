// A turn that is only a question put to a companion answers without the
// model's thinking on its first call (play-test 2026-12-19, Qwen3.6-35B on a
// home GPU: 35 s of a 35 s companion answer was thinking, 1.4 s without).
// Any other turn thinks as before, and a call that makes a tool call is
// followed by calls that think (src/lib/dm/dialogue-turn-logic.ts).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-companion-question-fast");
const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: "german" } });
const model = await fakeModel();
model.pointAt(world);
const { companionQuestionOnly } = await import("../src/lib/dm/dialogue-turn-logic.ts");
const { createCompanionUser } = await import("../src/lib/db/users.ts");
const { createSheet, markSheetAsCompanion } = await import("../src/lib/db/sheets.ts");

const sera = world.addHero({ name: "Sera", class: "cleric", level: 3 });
const nim = createSheet(world.campaignId, createCompanionUser("Nim").id, 3, { ...world.sheet(sera.id), name: "Nim Ashveil", class: "rogue", level: 3 });
markSheetAsCompanion(nim.id, "party", "steady");
const thinking = () => model.requests.map((body) => body.chat_template_kwargs?.enable_thinking);

async function turn(line, entries) {
  model.claims([]);
  model.script(entries);
  const message = await model.turn(world, line, sera.id, sera.userId);
  await settleQueue(world.campaignId);
  return message;
}

await test("A question to a companion answers without thinking; an action, or a question to nobody named, thinks", async () => {
  await turn("Sera fragt Nim: „Wie geht es dir nach dem Kampf?“", [reply({ text: "Nim zuckt mit den Schultern. „Ich lebe noch. Das reicht mir.“" })]);
  assert.deepEqual(thinking(), [false], "the companion's answer thought first");
  await turn("Sera durchsucht die Kisten im Lagerraum.", [reply({ text: "Zwischen alten Säcken findet Sera nur Staub und Mäusedreck." })]);
  assert.deepEqual(thinking(), [true], "an action thinks as before");
  await turn("Wer hat hier zuletzt gewohnt?", [reply({ text: "Niemand antwortet; nur der Wind pfeift durch die Ritzen." })]);
  assert.deepEqual(thinking(), [true], "a question to nobody named thinks as before");
});

await test("A companion question whose answer calls a tool thinks on the calls after it", async () => {
  await turn("Nim, siehst du da hinten etwas?", [
    reply({ calls: [call("request_roll", { characterId: nim.id, kind: "skill_check", skill: "perception", difficulty: "easy" })] }),
    reply({ text: "Nim kneift die Augen zusammen. „Nur Schatten“, sagt er." }),
  ]);
  const seen = thinking();
  assert.equal(seen[0], false);
  assert.ok(seen.slice(1, -1).every((value) => value === true), `later tool calls think: ${seen}`);
});

await test("The reading: every line asks, says little besides, and one names a companion", () => {
  assert.equal(companionQuestionOnly(["Nim, was hältst du davon?"], ["Nim Ashveil"]), true);
  assert.equal(companionQuestionOnly(["„Ashveil, bist du verletzt?“"], ["Nim Ashveil"]), true);
  assert.equal(companionQuestionOnly(["Nim, hilf mir!"], ["Nim Ashveil"]), false, "no question");
  assert.equal(companionQuestionOnly(["Was hältst du davon?"], ["Nim Ashveil"]), false, "nobody named");
  assert.equal(companionQuestionOnly(["Nimrod fragt: wo?"], ["Nim Ashveil"]), false, "a name inside another word");
  assert.equal(
    companionQuestionOnly(["Sera schleicht leise an den Wachen vorbei, klettert über die Mauer, öffnet das Tor von innen, winkt die anderen heran und fragt Nim dann, ob er den Weg zum Turm noch kennt?"], ["Nim Ashveil"]),
    false,
    "a scene of its own beside the question",
  );
  assert.equal(companionQuestionOnly([], ["Nim"]), false);
});

await finish();
