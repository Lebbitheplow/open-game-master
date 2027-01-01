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
const { asksForDice, askedCheckPrompt, askedCheckRolls, checksAskedUnrolled } = await import("../src/lib/dm/asked-check-logic.ts");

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

// Audit 2026-12-06, finding A2: beside a call that sends the turn to a
// follow-up, the check told with no roll was never looked for.
await test("A check told beside a call that needs a follow-up (a thing handed over) is held back too, and the send to the dice rides that follow-up: no call is added.", async () => {
  const told = "Nothing moves in the culvert, and you pocket the brass token from its ledge.";
  const token = call("grant_item", { characterId: wren.id, items: [{ item: "Brass token", tags: [] }], reason: "from the ledge" });
  model.script([reply({ text: told, calls: [token] }), reply({ calls: [perception()] }), reply({ text: "You hold your breath. Far up the culvert, something drags across the grating." })]);
  model.claims([]);
  const before = rolled();
  world.dice(13);
  const dm = await model.turn(world, "I take the token. Can I make a Perception check on the culvert first?", wren.id, wren.userId);
  world.clearDice();
  assert.equal(model.served(), 3, "the send-back cost a model call of its own");
  assert.equal(lastUser(1), askedCheckPrompt([{ characterId: wren.id, name: "Wren", quote: "I take the token. Can I make a Perception check on the culvert first?" }]));
  assert.equal(model.results(model.requests[1]).at(-1)?.id, token.id, "the grant's result was not sent before the correction");
  assert.equal(rolled() - before, 1, "the check was not rolled");
  assert.ok(dm?.content.includes("drags across the grating"), `the telling after the dice is missing: ${dm?.content}`);
  assert.ok(!dm?.content.includes("Nothing moves in the culvert"), `the telling with no dice reached the table: ${dm?.content}`);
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

const ASKED = [{ characterId: "c1", name: "Wren", lines: ["Can I make a Stealth check?"] }];
const moved = { name: "move_party", result: { ok: true } };

await test("A check's tool the turn called answers the ask when the engine ran it or ruled against it, and so does a check roll the turn recorded for that character.", () => {
  assert.equal(checksAskedUnrolled(ASKED, [], []).length, 1);
  for (const tool of ["request_roll", "group_check", "check_notice", "social_check", "take_action"]) {
    assert.deepEqual(checksAskedUnrolled(ASKED, [moved, { name: tool, result: { ok: true, total: 14 }, rolledFor: ["c1"] }], []), [], tool);
    // The game said no (a question that asks for no deed, a sheet that cannot act): a ruling the GM narrates.
    assert.deepEqual(checksAskedUnrolled(ASKED, [moved, { name: tool, result: { error: "Wren cannot act.", refused: "rules" }, rolledFor: ["c1"] }], []), [], `${tool} refused`);
    // Sent in the reply being read, and not answered yet.
    assert.deepEqual(checksAskedUnrolled(ASKED, [moved, { name: tool, result: null, rolledFor: ["c1"] }], []), [], `${tool} pending`);
    // A call that names nobody is made for the whole party.
    assert.deepEqual(checksAskedUnrolled(ASKED, [moved, { name: tool, result: { ok: true }, rolledFor: null }], []), [], `${tool} for everyone`);
  }
  assert.deepEqual(checksAskedUnrolled(ASKED, [moved], [{ characterId: "c1" }]), []);
});

// Arc run 2026-12-26 (F13): four players posted, one hero's check was
// rolled, and the two other checks asked for by name were told with no
// dice. Any roll at all used to answer every ask at the table.
await test("A roll or a check's call for one character answers nobody else's ask.", () => {
  const table = [
    { characterId: "tobin", name: "Tobin", lines: ['"Neris, one more thing before we go: what did Aldous say?" I watch her face closely. Is she keeping something from me? (Insight)'] },
    { characterId: "ilvane", name: "Ilvane", lines: ["She works it through from what she knows (Arcana)."] },
    { characterId: "pip", name: "Pip", lines: ["Pip stays at the wall by the thin man's door and keeps listening."] },
  ];
  const pipRolled = { name: "request_roll", result: { ok: true, total: 20 }, rolledFor: ["pip"] };
  assert.deepEqual(checksAskedUnrolled(table, [pipRolled], [{ characterId: "pip" }]).map((ask) => ask.characterId), ["tobin", "ilvane"]);
  assert.deepEqual(checksAskedUnrolled(table, [pipRolled, { name: "request_roll", result: null, rolledFor: ["tobin"] }], [{ characterId: "pip" }]).map((ask) => ask.characterId), ["ilvane"]);
  assert.deepEqual(checksAskedUnrolled(table, [], [{ characterId: "tobin" }, { characterId: "ilvane" }]), []);
  // A foe's own roll (a contest's side) is nobody's check.
  assert.equal(checksAskedUnrolled(table, [], [{ characterId: "someone-else" }]).length, 2);
  // One note names every ask still open.
  const note = askedCheckPrompt(checksAskedUnrolled(table, [pipRolled], [{ characterId: "pip" }]));
  assert.match(note, /Tobin \(".*\(Insight\)", characterId=tobin\) and Ilvane \("She works it through from what she knows \(Arcana\)\.", characterId=ilvane\)/);
});

await test("The ask is quoted from where it stands: a long line's check marked at its end is not cut off.", () => {
  const long = 'Tobin kneels by the widow and speaks low, the way he would at a deathbed, with his hand flat on the table between them so she can see it is empty and he means her no harm at all. "What did he say, just before he turned to the water?" Is she keeping something from me? (Insight)';
  const [ask] = checksAskedUnrolled([{ characterId: "tobin", name: "Tobin", lines: [long] }], [], []);
  assert.ok(ask.quote.endsWith("Is she keeping something from me? (Insight)"), ask.quote);
  assert.ok(ask.quote.length <= 160, ask.quote);
  assert.deepEqual(askedCheckRolls([ask]), [{ characterId: "tobin", skill: "insight" }]);
});

// Audit 2026-12-06, finding A10: a request_roll sent with a skill the engine
// could not read came back as a mistake to send again, the model told the
// check in prose instead, and the mistaken call counted as the check made.
await test("A check's tool answered with a mistake in the call (retry) rolled nothing and ruled nothing: the ask is still open.", () => {
  const mistaken = { name: "request_roll", result: { error: "Unknown skill.", retry: true }, rolledFor: ["c1"] };
  assert.equal(checksAskedUnrolled(ASKED, [moved, mistaken], []).length, 1);
  assert.deepEqual(checksAskedUnrolled(ASKED, [mistaken, { name: "request_roll", result: { total: 12 }, rolledFor: ["c1"] }], []), [], "sent again and rolled");
  assert.deepEqual(checksAskedUnrolled(ASKED, [mistaken], [{ characterId: "c1" }]), [], "a die the turn rolled for them still answers");
});

await test("The audit's turn: request_roll refused as a mistake, then the check told in prose, is sent back once and rolled.", async () => {
  const told = "Wren studies the alley for a long moment. Nothing stirs among the crates, and no one watches from the windows above.";
  model.script([
    reply({ calls: [call("request_roll", { kind: "skill_check", skill: "eyesight", characterId: wren.id, difficulty: "moderate", reason: "the alley" })] }),
    reply({ text: told }),
    reply({ calls: [perception()] }),
    reply({ text: "A shutter eases closed two floors up as Wren looks its way." }),
  ]);
  model.claims([]);
  const before = rolled();
  world.dice(16);
  const dm = await model.turn(world, "Can I make a Perception check on the alley before we go in?", wren.id, wren.userId);
  world.clearDice();
  assert.equal(model.results(model.requests[1]).at(-1)?.result.retry, true, "the first request_roll was not answered as a mistake");
  assert.equal(lastUser(2), askedCheckPrompt([{ characterId: wren.id, name: "Wren", quote: "Can I make a Perception check on the alley before we go in?" }]), "the telling with no dice was not sent back");
  assert.equal(rolled() - before, 1, "the check was not rolled");
  assert.ok(dm?.content.includes("shutter eases closed"), `the telling after the dice is missing: ${dm?.content}`);
  assert.ok(!dm?.content.includes("Nothing stirs among the crates"), `the telling with no dice reached the table: ${dm?.content}`);
});

await test("With no call left for the model to roll it in, the server rolls an asked check itself only where the line names exactly one skill (audit 2026-12-06 A6).", () => {
  const ask = (quote) => ({ characterId: "c1", name: "Wren", quote });
  assert.deepEqual(askedCheckRolls([ask("Can I make a Perception check on the alley?")]), [{ characterId: "c1", skill: "perception" }]);
  assert.deepEqual(askedCheckRolls([ask("Je peux faire un jet de Discrétion ?")]), [{ characterId: "c1", skill: "stealth" }]);
  assert.deepEqual(askedCheckRolls([ask("Can I roll for it?")]), [], "no skill named: the GM's to read");
  assert.deepEqual(askedCheckRolls([ask("Can I make a Dex save?")]), []);
  assert.deepEqual(askedCheckRolls([ask("Stealth or Acrobatics check, whichever fits?")]), [], "two skills named");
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
    assert.deepEqual(checksAskedUnrolled([{ characterId: "c1", name: "Wren", lines: [line] }], [], []), [], line);
  }
  assert.equal(checksAskedUnrolled([{ characterId: "c1", name: "Wren", lines: ["Ist das ein Vorwurf?", "Kann ich auf Heimlichkeit würfeln?"] }], [], [])[0]?.quote, "Kann ich auf Heimlichkeit würfeln?");
});

// ---- a check marked in brackets (arc run 2026-12-26, #50) ----
// The run's players marked the check beside what the character does. About
// a dozen were told with no roll: the reader wanted "check" or "roll".

const MARKED = [
  ['"Neris, one more thing before we go: what did Aldous say?" I watch her face closely. Is she keeping something from me? (Insight)', "insight"],
  ['"It comes from under the bell, not from it. What school of magic is this?" She works it through from what she knows (Arcana).', "arcana"],
  ["Grusha lies flat in the bow and listens for the current: which way is the water pulling? (Survival)", "survival"],
  ["Pip crosses the lane low and quick. (Stealth, with Guidance)", "stealth"],
  ["Grusha goes first into the black water. (Athletics to swim it)", "athletics"],
  ["Pip puts his ear to the crack. (Perception, listening for how many)", "perception"],
  ["Pip listens at the stair's edge. (Perception by hearing)", "perception"],
  ["Grusha sets her shoulder to the door. (Athletics, Tobin helping)", "athletics"],
  ['"Are you here to hold that thing, or to free it?" (Insight on Vesh)', "insight"],
  ["Ilvane lays the tag on the mark and speaks the line. (Arcana, with advantage from Vesh's help)", "arcana"],
  ["Ilvane reads the last line through the relic. (Arcana, DC 20 as before, with advantage from Pip's Help and Guidance from Tobin)", "arcana"],
  ["Ilvane reads the plans by the window. (History, with the lamp right beside her)", "history"],
  ["Pip leans over the tally-man's desk while the big one talks. (Sleight of Hand to turn the page)", "sleight_of_hand"],
  ["Pip kneels at the lock. (thieves' tools and Perception)", "perception"],
  ["Ilvane puts her palm on the tide-relic, with Guidance on her and Vesh holding the page (Help). Arcana, to finish the rite and bind the Tidefather.", "arcana"],
  ["[Religion] Tobin lays a palm on the black brick.", "religion"],
  ["Ich lausche an der Tür. (Wahrnehmung)", "perception"],
  ["Je me glisse le long du mur. (Discrétion)", "stealth"],
];
const TWO_MARKED = [
  '"Away from the water! Up the hill, all of you!" (Persuasion or Intimidation, to move the crowd)',
  "Tobin turns the body over. (Investigation or Medicine, whichever fits)",
  "Pip works at the catch. (thieves' tools or Sleight of Hand)",
];
// Brackets and skill words that mark no check.
const UNMARKED = [
  '"Jorin. I will remember it." I step into Corl\'s boat and it sits lower for it.',
  "I ask the priest about the bell (history of it, who cast it and when).",
  "Tobin keeps his voice level (the Persuasion can wait until she has stopped crying).",
  "Pip shrugs (perception is everything in his trade).",
  "Ilvane, with her insight into wards, reads on.",
  "We study the arcana of the old ward together.",
  "Grusha holds the door (she is no good at stealth anyway).",
  "I show her the tag (the brass one, from the Marrow's Lark).",
  "Nature has reclaimed the lower stair.",
  "Pip palms the coin (sleight of hand is his whole religion).",
];

await test("A skill marked in brackets beside the deed, or opening a sentence with its purpose, asks for that check, in the run's own lines.", () => {
  for (const [line, skill] of MARKED) {
    assert.equal(asksForDice(line), true, line);
    const [ask] = checksAskedUnrolled([{ characterId: "c1", name: "Hero", lines: [line] }], [], []);
    assert.deepEqual(askedCheckRolls([ask]), skill === "perception" && line.includes("thieves") ? [{ characterId: "c1", skill }] : [{ characterId: "c1", skill }], line);
  }
  for (const line of TWO_MARKED) {
    assert.equal(asksForDice(line), true, line);
  }
  // Two skills offered: the GM picks, the server rolls neither by itself.
  assert.deepEqual(askedCheckRolls(checksAskedUnrolled([{ characterId: "c1", name: "Hero", lines: [TWO_MARKED[0]] }], [], [])), []);
});

await test("A bracket that only uses a skill's word, and a skill's word in a sentence, mark no check.", () => {
  for (const line of UNMARKED) {
    assert.equal(asksForDice(line), false, line);
  }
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

// ---- the run's turn, end to end ----

await test("Two players post, one check is rolled and the other is told in prose: the reply is held back and the model is sent to roll the one still owed, by name.", async () => {
  const tobin = world.addHero({ name: "Tobin", class: "cleric", level: 1, abilities: { wis: 16 } });
  const told = "Wren reaches the gate unseen. The widow meets Tobin's eye and holds it: she is hiding nothing but grief.";
  model.script([
    reply({ calls: [call("request_roll", { kind: "skill_check", skill: "stealth", characterId: wren.id, difficulty: "moderate", reason: "to the gate" })] }),
    reply({ text: told }),
    reply({ calls: [call("request_roll", { kind: "skill_check", skill: "insight", characterId: tobin.id, difficulty: "moderate", reason: "the widow's face" })] }),
    reply({ text: "Wren is at the gate before the lamp swings round. The widow's hand closes on the basket: there is a thing she has not said." }),
  ]);
  model.claims([]);
  const before = rolled();
  world.dice([14, 15]);
  world.say("player", '"What did he say, just before he turned to the water?" I watch her face closely. Is she keeping something from me? (Insight)', tobin);
  const dm = await model.turn(world, "I slip ahead along the wall to the gate. (Stealth)", wren.id, wren.userId);
  world.clearDice();
  assert.equal(model.served(), 4, "the model was not sent back for the check still owed");
  assert.equal(lastUser(2), askedCheckPrompt([{ characterId: tobin.id, name: "Tobin", quote: '"What did he say, just before he turned to the water?" I watch her face closely. Is she keeping something from me? (Insight)' }]));
  assert.equal(rolled() - before, 2, "both checks were not rolled");
  assert.ok(!dm?.content.includes("hiding nothing but grief"), `the check told with no dice reached the table: ${dm?.content}`);
  assert.ok(dm?.content.includes("a thing she has not said"), dm?.content);
});

model.close();
await finish();
