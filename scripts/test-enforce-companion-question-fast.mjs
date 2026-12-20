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

async function turn(line, entries, extra = {}) {
  model.claims([]);
  model.script(entries);
  const message = await model.turn(world, line, sera.id, sera.userId, extra);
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

// What the question asks for decides, not its question mark: a companion
// asked to do a thing (pick a lock, heal, look for something) is asked for a
// deed, and the call that rolls or casts it comes from a model that thinks.
await test("A companion asked to do something thinks, as a question to a companion who fell does, and a card beside the question", async () => {
  await turn("Nim, kannst du das Schloss knacken?", [reply({ text: "Nim kniet sich vor das Schloss." })]);
  assert.deepEqual(thinking(), [true], "a companion asked to pick a lock is asked for a check");
  await turn("Nim, siehst du da hinten etwas?", [reply({ text: "Nim späht in den Gang." })]);
  assert.deepEqual(thinking(), [true], "a companion asked to look is asked for a check");
  await turn("Nim, wie spät ist es?", [reply({ text: "Nim blickt zum Himmel." })], { intent: { card: "basic", action: "dodge" } });
  assert.ok(thinking().every((value, at, all) => value === true || at === all.length - 1), `a card played beside the question keeps the thinking: ${thinking()}`);
  world.patch(nim.id, { currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  await turn("Nim, wie geht es dir?", [reply({ text: "Nim antwortet nicht mehr." })]);
  assert.deepEqual(thinking(), [true], "a companion who fell does not stand there to answer");
  world.patch(nim.id, { currentHp: 10, deathSaves: { successes: 0, failures: 0, stable: false, dead: false } });
});

await test("A companion question whose answer calls a tool thinks on the calls after it", async () => {
  await turn("Nim, was siehst du da hinten?", [
    reply({ calls: [call("request_roll", { characterId: nim.id, kind: "skill_check", skill: "perception", difficulty: "easy" })] }),
    reply({ text: "Nim kneift die Augen zusammen. „Nur Schatten“, sagt er." }),
  ]);
  const seen = thinking();
  assert.equal(seen[0], false);
  assert.ok(seen.slice(1, -1).every((value) => value === true), `later tool calls think: ${seen}`);
});

await test("The reading: every line asks for what the companion knows or thinks, none for a deed, and one speaks to a companion", () => {
  const german = (lines, names = ["Nim Ashveil"]) => companionQuestionOnly(lines, names, "german");
  assert.equal(german(["Nim, was hältst du davon?"]), true);
  assert.equal(german(["„Ashveil, wie schlimm ist es?“"]), true, "by a word of the name that is a name");
  assert.equal(german(["Wie geht es dir, Nim?"]), true, "the name after the question");
  assert.equal(german(["Nim! Was ist passiert?"]), true, "the name called first");
  assert.equal(german(["Sera fragt Nim: „Wie geht es dir?“", "Was macht dein Arm?"]), true, "a second line that only asks");
  assert.equal(german(["Nim, hilf mir!"]), false, "no question");
  assert.equal(german(["Was hältst du davon?"]), false, "nobody spoken to");
  assert.equal(german(["Nimrod fragt: wo?"]), false, "a name inside another word");
  assert.equal(german(["Nim, kannst du Arin heilen?"]), false, "a cast asked for");
  assert.equal(german(["Nim, gibst du mir deinen Dolch?"]), false, "a thing asked for");
  assert.equal(german(["Nim, greifst du den Wächter an?"]), false, "an attack asked for");
  assert.equal(german(["Nim, wo ist der Schlüssel? Bitte würfle auf Wahrnehmung."]), false, "a roll asked for");
  assert.equal(german(["Nim, wie geht es dir?", "Ich schleiche zur Tür?"]), false, "a deed on another line");
  assert.equal(german(["Bemerkt Nim die Falle?"]), false, "a question about the companion, put to the GM");
  assert.equal(german(["Was hältst du von dem Plan?"], ["Karl von Stein"]), false, "a particle of a name is no name");
  assert.equal(
    german(["Sera schleicht leise an den Wachen vorbei, klettert über die Mauer, öffnet das Tor von innen, winkt die anderen heran und fragt Nim dann, ob er den Weg zum Turm noch kennt?"]),
    false,
    "a scene of its own beside the question",
  );
  assert.equal(german([], ["Nim"]), false);
  // The other table languages the direct-question words cover.
  assert.equal(companionQuestionOnly(["Nim, what do you think?"], ["Nim Ashveil"], "english"), true);
  assert.equal(companionQuestionOnly(['I ask Nim, "Where did you learn that?"'], ["Nim Ashveil"], "english"), true);
  assert.equal(companionQuestionOnly(["Nim, can you heal Arin?"], ["Nim Ashveil"], "english"), false);
  assert.equal(companionQuestionOnly(["Does Nim notice the trap?"], ["Nim Ashveil"], "english"), false);
  assert.equal(companionQuestionOnly(["Do I see the trap?"], ["Vex the Bold"], "english"), false, "\"the\" of a name is no name");
  assert.equal(companionQuestionOnly(["Will the guard let us pass?"], ["Will Turner"], "english"), false, "a question that only opens like a name");
  assert.equal(companionQuestionOnly(["Mira, qu'en penses-tu ?"], ["Mira"], "french"), true);
  assert.equal(companionQuestionOnly(["Mira, est-ce que tu peux soigner Arin ?"], ["Mira"], "french"), false);
  assert.equal(companionQuestionOnly(["Mira, ¿qué opinas?"], ["Mira"], "spanish"), true);
  assert.equal(companionQuestionOnly(["Mira, ¿puedes curar a Arin?"], ["Mira"], "spanish"), false);
  assert.equal(companionQuestionOnly(["Mira, ne düşünüyorsun?"], ["Mira"], "turkish"), true);
  assert.equal(companionQuestionOnly(["Mira, kapıyı açabilir misin?"], ["Mira"], "turkish"), false);
  // A table language with no question words here keeps the thinking.
  assert.equal(companionQuestionOnly(["Mira, cosa ne pensi?"], ["Mira"], "italian"), false);
  assert.equal(companionQuestionOnly(["Мира, что ты думаешь?"], ["Мира"], "russian"), false);
});

model.close();
finish();
