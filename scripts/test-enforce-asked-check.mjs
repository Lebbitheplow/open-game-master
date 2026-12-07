// A check a player asks for by name is rolled, never told in prose (issue
// 1219). In solo play a player asked for Stealth, Perception and their wolf's
// Perception before going on into a sluice vault; the narrator told what the
// wolf noticed ("your wolf lifts its muzzle without a growl"), moved the
// party, and rolled nothing.
//   - a reply that tells a check the player asked for, with no die rolled and
//     no check's tool called this turn, is held back, and the model is sent
//     once to roll it and narrate from the result;
//   - a turn that rolled, a line that asks for no check, and a character the
//     AI plays are left alone;
//   - what asks for dice is read in each language the server plays in, and an
//     English "roll" or "probe" that asks for nothing ("I roll under the
//     table") is not an ask.
// A pet's own check (request_roll petName) is held by test-enforce-pets.mjs,
// and a question that asks for the check by name by
// test-enforce-question-no-roll.mjs.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-asked-check");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { asksForDice, askedCheckPrompt, checksAskedUnrolled } = await import("../src/lib/dm/asked-check-logic.ts");

const wren = world.addHero({ name: "Wren", class: "ranger", level: 3, abilities: { wis: 14, dex: 14 } });

const model = await fakeModel();
model.pointAt(world);

const rolled = () => listRecentRolls(world.campaignId, 500).length;
const perception = () => call("request_roll", { kind: "skill_check", skill: "perception", characterId: wren.id, dc: 12, reason: "listening at the sluice" });
const lastUser = (index) => model.requests[index]?.messages.at(-1)?.content ?? "";

// ---- the report ----

await test("A reply that tells a Perception check the player asked for, with no roll, is held back and sent once to roll it; the table reads the telling that follows the dice.", async () => {
  const told = "Nothing stirs below; the water runs on undisturbed.";
  model.script([
    reply({ text: told }),
    reply({ calls: [perception()] }),
    reply({ text: "You hold still and listen. Somewhere below, a gate groans on its chain." }),
  ]);
  model.claims([]);
  const before = rolled();
  world.dice(15);
  const dm = await model.turn(world, "Before we go down, can I make a Perception check?", wren.id, wren.userId);
  world.clearDice();
  assert.equal(model.served(), 3, "the model was not sent back to roll");
  assert.equal(lastUser(1), askedCheckPrompt([{ characterId: wren.id, name: "Wren", quote: "Before we go down, can I make a Perception check?" }]));
  assert.equal(rolled() - before, 1, "the check was not rolled");
  assert.ok(dm?.content.includes("a gate groans"), `the telling after the dice is missing: ${dm?.content}`);
  assert.ok(!dm?.content.includes(told), `the telling with no dice reached the table: ${dm?.content}`);
});

await test("The report's reply: the check told beside move_party is held back the same way, and the move it made stands.", async () => {
  model.script([
    reply({
      text: "The vault is quiet; nothing urges you to stop, and you descend the iron stair.",
      calls: [call("move_party", { locationName: "Sluice Vault", layoutDescription: "A square stone chamber; an iron stair on the west wall leads down to a channel that runs north to south under three sluice gates.", visionClear: true })],
    }),
    reply({ calls: [call("request_roll", { kind: "skill_check", skill: "stealth", characterId: wren.id, dc: 12 })] }),
    reply({ text: "You ease down the stair without a sound." }),
  ]);
  model.claims([]);
  const before = rolled();
  world.dice(14);
  await model.turn(world, "I'd like to roll Stealth before we go on.", wren.id, wren.userId);
  world.clearDice();
  assert.equal(model.served(), 3);
  assert.match(lastUser(1), /^\[System\] Wren \("I'd like to roll Stealth before we go on\.", characterId=/);
  assert.equal(rolled() - before, 1);
});

// ---- what stays as it was ----

await test("A turn that rolled the check is not sent back.", async () => {
  model.script([reply({ calls: [perception()] }), reply({ text: "You catch the drip of water and nothing more." })]);
  model.claims([]);
  world.dice(12);
  await model.turn(world, "Can I make a Perception check?", wren.id, wren.userId);
  world.clearDice();
  assert.equal(model.served(), 2);
});

await test("A line that asks for no check is not sent back: the GM rules whether it needs dice.", async () => {
  model.script([reply({ text: "You start down the stair." })]);
  model.claims([]);
  await model.turn(world, "We head down the stair.", wren.id, wren.userId);
  assert.equal(model.served(), 1);
});

await test("A check's tool the turn called answers the ask, even refused, and so does any die the turn rolled.", () => {
  const asked = [{ characterId: "c1", name: "Wren", lines: ["Can I make a Stealth check?"] }];
  assert.equal(checksAskedUnrolled(asked, [], 0).length, 1);
  for (const tool of ["request_roll", "group_check", "check_notice", "social_check", "take_action"]) {
    assert.deepEqual(checksAskedUnrolled(asked, ["move_party", tool], 0), [], tool);
  }
  assert.deepEqual(checksAskedUnrolled(asked, ["move_party"], 1), []);
});

// ---- what asks for dice ----

await test("What asks for dice, in each language the server plays in, and what does not.", () => {
  for (const line of [
    "Can I make a Stealth check before we go on?",
    "I'd like to roll Perception.",
    "Can my wolf make a Perception check?",
    "Could I roll to climb it?",
    "Can I roll for it?",
    "I roll a d20.",
    "Investigation check on the gates.",
    "I make a Wisdom (Perception) check.",
    "Can I make a Dex save?",
    "Je peux faire un jet de Discrétion ?",
    "¿Puedo hacer una tirada de Sigilo?",
    "¿Puedo tirar Percepción?",
    "Darf ich eine Athletikprobe machen?",
    "Kann ich würfeln?",
    "Wahrnehmungswurf, bitte.",
  ]) {
    assert.equal(asksForDice(line), true, line);
  }
  for (const line of [
    "How do we get up there?",
    "I roll under the table.",
    "I roll to the side.",
    "We roll the barrel down the ramp.",
    "I probe the wall with my staff.",
    "I check the door.",
    "¿Puedo tirar de la cuerda?",
    "Is there any medicine in the cart?",
  ]) {
    assert.equal(asksForDice(line), false, line);
  }
});

// ---- a dice word is no request by itself (audit 2026-12-06, B1) ----
// "Vorwurf" holds "wurf", "prueba de eso" is proof, "jet d'eau" a fountain,
// and "Do I have to roll for that?" asks the GM about the rules. Each read as
// a check asked for, and the server then ordered a roll nobody wanted.

const EVERYDAY = [
  "Das ist ein schwerer Vorwurf, Tamsin.",
  "„Das ist ein schwerer Vorwurf, Tamsin.“",
  "Ist das ein Vorwurf?",
  "Das Dorf liegt nur einen Steinwurf entfernt.",
  "Ich zeige ihm meinen Entwurf der Karte.",
  "Das war eine echte Mutprobe.",
  "Ich nehme eine Probe von dem Schleim.",
  "Ich lege den Mantel als Überwurf um.",
  "Macht ihr hier eine Kostprobe?",
  "Was war das für ein Wurf?",
  "Ich spiele mit dem Wirt eine Runde Würfel.",
  "On est à un jet de pierre du village.",
  "Il y a un jet d'eau sur la place ?",
  "C'est un test de loyauté, c'est ça ?",
  "¿Tienes alguna prueba de eso, Tamsin?",
  "No hay pruebas de que fuera él.",
  "Voy a tirar la antorcha al pozo.",
  "Quiero tirar la puerta abajo.",
  "His history checks out, right?",
  "Medicine saves lives, friend.",
];
const RULES_QUESTIONS = [
  "Do I have to roll for that?",
  "Do I have to roll for that, or can I just walk up the stairs?",
  "Do I need to roll to climb that?",
  "What would I need to roll to climb that?",
  "What would I roll for climbing that?",
  "Would that be an Athletics check or Acrobatics?",
  "How hard is the Athletics check?",
  "Muss ich dafür würfeln?",
  "Muss ich dafür würfeln, wenn ich da hochklettern will?",
  "Was müsste ich würfeln, um da hochzukommen?",
  "Wäre das eine Athletikprobe?",
  "Wie schwer wäre eine Athletikprobe?",
  "Est-ce que je dois faire un jet de Force pour ça ?",
  "Faut-il faire un jet de Discrétion ?",
  "Dois-je faire un jet de Discrétion ?",
  "¿Tengo que hacer una tirada para eso?",
  "¿Tengo que tirar los dados?",
  "¿Hay que hacer una tirada de Sigilo?",
];

await test("A dice word inside an everyday word, or beside one, asks for no dice.", () => {
  for (const line of EVERYDAY) {
    assert.equal(asksForDice(line), false, line);
  }
});

await test("A question about the rules (must I roll, what would I roll, would that be a check) asks for no dice, and a request after it still does.", () => {
  for (const line of RULES_QUESTIONS) {
    assert.equal(asksForDice(line), false, line);
  }
  assert.equal(asksForDice("Do I have to roll for that? If so, I roll Athletics."), true);
  assert.equal(asksForDice("Muss ich dafür würfeln? Dann würfle ich auf Athletik."), true);
});

await test("A dice word in a request, and a check named as one, still ask for dice in each language.", () => {
  for (const line of [
    "Roll for a perception check.",
    "Let me roll for it.",
    "May I roll for it?",
    "Can we all make Stealth checks?",
    "Stealth roll, please.",
    "I make a saving throw.",
    "Kann ich auf Heimlichkeit würfeln?",
    "Ich würfle auf Athletik.",
    "Ich möchte würfeln.",
    "Darf ich einen Athletik-Wurf machen?",
    "Kann ich eine Probe auf Athletik ablegen?",
    "Heimlichkeitswurf.",
    "Athletikprobe!",
    "Ich mache einen Rettungswurf.",
    "Puis-je faire un jet de Force ?",
    "Jet de Discrétion.",
    "Un jet d'Athlétisme pour grimper.",
    "Je lance les dés.",
    "Tirada de Sigilo.",
    "¿Hago una prueba de Atletismo?",
    "¿Puedo tirar para trepar?",
    "Tiro los dados.",
    "Quiero tirar Atletismo.",
  ]) {
    assert.equal(asksForDice(line), true, line);
  }
});

await test("checksAskedUnrolled owes nothing for an everyday word or a rules question, and still owes the check a player asked for.", () => {
  for (const line of [...EVERYDAY, ...RULES_QUESTIONS]) {
    assert.deepEqual(checksAskedUnrolled([{ characterId: "c1", name: "Wren", lines: [line] }], [], 0), [], line);
  }
  assert.equal(checksAskedUnrolled([{ characterId: "c1", name: "Wren", lines: ["Ist das ein Vorwurf?", "Kann ich auf Heimlichkeit würfeln?"] }], [], 0)[0]?.quote, "Kann ich auf Heimlichkeit würfeln?");
});

let told_at = 0;
for (const line of ["„Das ist ein schwerer Vorwurf, Tamsin.“", "¿Tienes alguna prueba de eso, Tamsin?", "Do I have to roll for that, or can I just walk up the stairs?", "Muss ich dafür würfeln, wenn ich da hochklettern will?"]) {
  await test(`A reply to a line that asks for no check is not held back, and no roll is ordered: ${line}`, async () => {
    // Each turn is told in its own words: the same short reply given again
    // is sent back as a repeat (narration-tidy-logic.ts toldWhole).
    const told = `Tamsin holds your eye a moment, then looks away from the ${["ledger", "lantern", "stair", "wall"][told_at++ % 4]}.`;
    model.script([reply({ text: told }), reply({ calls: [perception()] }), reply({ text: "The dice fall." })]);
    model.claims([]);
    const before = rolled();
    world.dice(15);
    const dm = await model.turn(world, line, wren.id, wren.userId);
    world.clearDice();
    assert.equal(model.served(), 1, "the model was sent back to roll a check nobody asked for");
    assert.equal(rolled() - before, 0, "a roll was made");
    assert.ok(dm?.content.includes(told), `the reply did not reach the table: ${dm?.content}`);
  });
}

model.close();
await finish();
