// A player character speaks only words its player gave it (play-test
// 2026-12-19, Qwen3.6-35B). The prompt forbids inventing a player
// character's words, and the model did it all the same: the player offered
// help and asked three questions, and the narration answered for her: Sera
// nickt entschlossen. „Wir nehmen den Auftrag an.“ The claims reader already
// names who speaks each quoted line, in the reply's own read, so a line it
// gives a player's character that shares no word with what the players
// wrote this turn is cut from the story at the end of the turn, at no model
// call. A line that echoes or puts into speech what the player wrote stays,
// and so does a companion the GM plays.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-pc-speech-said");
const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: "german" } });
const model = await fakeModel();
model.pointAt(world);

const sera = world.addHero({ name: "Sera", class: "cleric", level: 3 });
const { createCompanionUser } = await import("../src/lib/db/users.ts");
const { createSheet, markSheetAsCompanion, setCompanionCommander } = await import("../src/lib/db/sheets.ts");
const wix = createSheet(world.campaignId, createCompanionUser("Wix").id, 3, { ...world.sheet(sera.id), name: "Wix", class: "rogue", level: 3 });
markSheetAsCompanion(wix.id, "party", "steady");

async function turn(line, text, claims) {
  model.script([reply({ text })]);
  model.claims([claims, claims]);
  const message = await model.turn(world, line, sera.id, sera.userId);
  await settleQueue(world.campaignId);
  return message;
}

await test("A line the narration gives a player's character that the player never said is cut, and the rest of the story stays", async () => {
  const message = await turn(
    "Sera bietet ihre Hilfe an und fragt: Wer hat die Karawane überfallen? Wann? Wie viele waren es?",
    "Der Händler atmet hörbar auf. Sera nickt entschlossen. „Wir nehmen den Auftrag an.“ Der Händler drückt ihr dankbar die Hand und erzählt von dem Überfall am Pass.",
    [{ kind: "speaker", ref: sera.id, quote: "Wir nehmen den Auftrag an." }],
  );
  const content = message?.content ?? "";
  assert.doesNotMatch(content, /Wir nehmen den Auftrag an/, `the invented line stayed: ${content}`);
  assert.match(content, /atmet hörbar auf/);
  assert.match(content, /drückt ihr dankbar die Hand/);
  assert.ok(!(message?.speech ?? []).some((entry) => entry.speaker.id === sera.id), "nor is it stored as Sera's line");
});

await test("A line that puts the player's own words into speech stays", async () => {
  const asked = await turn(
    "Sera fragt den Wirt nach Arbeit.",
    "Sera lehnt sich über den Tresen. „Habt Ihr Arbeit für eine Klerikerin?“ Der Wirt kratzt sich am Kinn.",
    [{ kind: "speaker", ref: sera.id, quote: "Habt Ihr Arbeit für eine Klerikerin?" }],
  );
  assert.match(asked?.content ?? "", /Habt Ihr Arbeit für eine Klerikerin/);
  const quoted = await turn(
    'Sera sagt: "Ich bleibe bei den Verwundeten."',
    "„Ich bleibe bei den Verwundeten“, sagt Sera ruhig. Der Hauptmann nickt knapp.",
    [{ kind: "speaker", ref: sera.id, quote: "Ich bleibe bei den Verwundeten" }],
  );
  assert.match(quoted?.content ?? "", /Ich bleibe bei den Verwundeten/);
});

// Play-test r13 (2026-12-19): the reader gave the companion's answers to the
// player's character whenever a sentence named her, and they were cut. A
// line is cut only where the prose makes it hers: a tag that names her as
// the one speaking, or, with no tag, a sentence just before that opens on
// her name. The tag goes with the line.
await test("A line the reader gives the player's character but the prose gives a companion stays, and a cut line takes its tag", async () => {
  const nim = await turn(
    "Sera schaut Wix fragend an.",
    "Wix stellt sich neben die Tür und lauscht. Er blickt zu Sera. „Soll ich die Tür aufbrechen?“ Drinnen knarrt etwas.",
    [{ kind: "speaker", ref: sera.id, quote: "Soll ich die Tür aufbrechen?" }],
  );
  assert.match(nim?.content ?? "", /Soll ich die Tür aufbrechen/, "the companion's question was cut");
  const nod = await turn(
    "Sera nimmt den Auftrag der Bürgermeisterin an.",
    "Die Bürgermeisterin lächelt erleichtert. Wix nickt ebenfalls. „Wir erkunden den verlassenen Turm am Stadtrand.“ Draußen schlägt die Glocke.",
    [{ kind: "speaker", ref: sera.id, quote: "Wir erkunden den verlassenen Turm am Stadtrand." }],
  );
  assert.match(nod?.content ?? "", /verlassenen Turm am Stadtrand/, "a line after the companion's nod is his");
  const tagged = await turn(
    "Sera sieht sich auf der Lichtung um.",
    "Der Pfad teilt sich vor einer alten Eiche. „Wohin geht der Weg jetzt?“, fragt sich Sera leise. Der verlassene Turm ragt hinter den Bäumen auf.",
    [{ kind: "speaker", ref: sera.id, quote: "Wohin geht der Weg jetzt?" }],
  );
  assert.doesNotMatch(tagged?.content ?? "", /Wohin geht der Weg|fragt sich Sera/, `the line or its tag stayed: ${tagged?.content}`);
  assert.match(tagged?.content ?? "", /teilt sich vor einer alten Eiche\. Der verlassene Turm ragt/);
});

// Play-test r14: a companion the player commands (as in solo play) counted
// as a player's character, and its own tagged lines were cut.
await test("A companion the player commands still speaks its own lines", async () => {
  // A player's seat commands it (the owner holds the GM seat here).
  const brann = world.addHero({ name: "Brann", class: "fighter", level: 3 });
  setCompanionCommander(wix.id, brann.userId);
  const message = await turn(
    "Sera wartet still im Gang.",
    "Wix greift nach seinem Schwertgriff. „Soll ich die Tür weiter öffnen?“, fragt Wix leise. Kalte Luft zieht heraus.",
    [{ kind: "speaker", ref: wix.id, quote: "Soll ich die Tür weiter öffnen?" }],
  );
  assert.match(message?.content ?? "", /Soll ich die Tür weiter öffnen/, "the commanded companion's line was cut");
  setCompanionCommander(wix.id, null);
});

await test("A companion the GM plays speaks as the GM tells it", async () => {
  const message = await turn(
    "Sera schaut sich im Lager um.",
    "Wix grinst schief. „Hier stinkt es nach Ärger.“ Das Feuer knistert.",
    [{ kind: "speaker", ref: wix.id, quote: "Hier stinkt es nach Ärger." }],
  );
  assert.match(message?.content ?? "", /Hier stinkt es nach Ärger/);
});

// A line is cut from the story the table reads, so a doubt keeps it. Each of
// these lost something the player gave, or more of the story than the line.
await test("A short line the player wrote stays, and the same line no player wrote is cut", async () => {
  const text = "Der Händler sieht sie fragend an. „Ja“, sagt Sera. Er lächelt zufrieden.";
  const claims = [{ kind: "speaker", ref: sera.id, quote: "Ja" }];
  // "Ja" has no word a search compares: it matched nothing, the player's own
  // "Ja." included.
  const said = await turn('Sera sagt: "Ja."', text, claims);
  assert.match(said?.content ?? "", /„Ja“, sagt Sera\./, `the player's own word was cut: ${said?.content}`);
  // Another passage: the same one told twice is sent back as a loop.
  const invented = await turn("Sera wartet ab.", "Die Wirtin stellt den Krug ab. „Ja“, sagt Sera. Draußen bellt ein Hund.", claims);
  assert.doesNotMatch(invented?.content ?? "", /„Ja“|sagt Sera/, `the answer given for her stayed: ${invented?.content}`);
  assert.match(invented?.content ?? "", /stellt den Krug ab\. Draußen bellt ein Hund\./);
});

await test("A player's line written in English and told in the table's language stays", async () => {
  const message = await turn(
    'Sera says: "I will keep watch with the healer."',
    "„Ich halte bei der Heilerin Wache“, sagt Sera ruhig. Die Heilerin nickt dankbar.",
    [{ kind: "speaker", ref: sera.id, quote: "Ich halte bei der Heilerin Wache" }],
  );
  assert.match(message?.content ?? "", /Ich halte bei der Heilerin Wache/, `the player's own line, told in German, was cut: ${message?.content}`);
});

// The same rules on English words, read without a turn.
await test("A short English line is held to the player's every word, and English is told from the table's language", async () => {
  const { unsaidPlayerLines, writtenInEnglish } = await import("../src/lib/dm/pc-speech-logic.ts");
  const { stopWordsFor } = await import("../src/lib/language/language.ts");
  const line = (text) => [{ line: text, speaker: { kind: "pc", id: "c1", name: "Sera" } }];
  const english = stopWordsFor("english");
  assert.equal(unsaidPlayerLines(line("No."), new Set(["c1"]), ['I shake my head. "No."'], english).length, 0);
  assert.equal(unsaidPlayerLines(line("No."), new Set(["c1"]), ["I look at the guard."], english).length, 1);
  const german = stopWordsFor("german");
  assert.equal(writtenInEnglish(['Sera says: "I will stay with the wounded."'], german, english), true);
  assert.equal(writtenInEnglish(["Ich will mit der Wache reden."], german, english), false);
  assert.equal(writtenInEnglish(["Sera wartet ab."], german, english), false);
  assert.equal(writtenInEnglish(["I wait with the others."], english, english), false);
});

await test("A line whose tag tells more of the story than who spoke stays with it", async () => {
  const message = await turn(
    "Sera greift den Goblin mit dem Streitkolben an.",
    "„Für die Morgenröte!“, ruft Sera und lässt ihren Streitkolben auf den Goblin niedersausen. Der Goblin taumelt zurück.",
    [{ kind: "speaker", ref: sera.id, quote: "Für die Morgenröte!" }],
  );
  assert.match(message?.content ?? "", /lässt ihren Streitkolben auf den Goblin niedersausen/, `the blow went with the battle cry: ${message?.content}`);
});

await test("A cut line takes its own tag and no earlier line's", async () => {
  const message = await turn(
    'Sera sagt: "Ich bleibe hier."',
    "„Ich bleibe hier“, sagt Sera. Der Händler nickt. „Wir nehmen den Auftrag an“, sagt Sera. Er lächelt.",
    [
      { kind: "speaker", ref: sera.id, quote: "Ich bleibe hier" },
      { kind: "speaker", ref: sera.id, quote: "Wir nehmen den Auftrag an" },
    ],
  );
  // The tag's words took the first sentence that held them: the player's own
  // line went, and the invented line's tag stayed behind ("nickt., sagt Sera.").
  assert.equal(message?.content, "„Ich bleibe hier“, sagt Sera. Der Händler nickt. Er lächelt.");
  assert.deepEqual((message?.speech ?? []).filter((entry) => entry.speaker.id === sera.id).map((entry) => entry.line), ["Ich bleibe hier"]);
});

// The cut's rules on English prose, read without a turn.
await test("English tags: a line that closes on a comma runs on into its tag", async () => {
  const { pcLineCuts } = await import("../src/lib/dm/pc-speech-logic.ts");
  const { withoutSentences } = await import("../src/lib/dm/claims-logic.ts");
  const cut = (text, line) => {
    const found = pcLineCuts(text, line, ["Sera"]);
    return found ? `${text.slice(0, found.from)}${withoutSentences(text.slice(found.from, found.to), found.pieces)}${text.slice(found.to)}`.replace(/ {2,}/g, " ").trim() : text;
  };
  const story = 'The merchant sighs. "We\'ll take the job," Sera says. The merchant beams.';
  assert.equal(cut(story, "We'll take the job"), "The merchant sighs. The merchant beams.");
  assert.equal(cut(story.replace("Sera says", "says Sera"), "We'll take the job"), "The merchant sighs. The merchant beams.");
  // A tag that names someone else, or carries the story, cuts nothing.
  const other = 'Sera waits. "We\'ll take the job," the merchant says to Sera. He beams.';
  assert.equal(cut(other, "We'll take the job"), other);
  // One line its tag splits goes whole: cut by its halves, the first stayed
  // behind alone (issue 1686). A half its player did say keeps all of it.
  const halves = 'The courier swallows. "Talk," Sera says quietly, "and you walk away. Scream, and you don\'t." His hands come up.';
  const both = new Set(["Talk,", "and you walk away. Scream, and you don't."]);
  for (const half of both) {
    const found = pcLineCuts(halves, half, ["Sera"], both);
    assert.deepEqual(found?.pieces, [], half);
    assert.equal(`${halves.slice(0, found.from)}${halves.slice(found.to)}`, "The courier swallows.  His hands come up.");
  }
  assert.equal(pcLineCuts(halves, "Talk,", ["Sera"], new Set(["Talk,"])), null);
  assert.equal(pcLineCuts(halves.replace("Sera says", "the guard says"), "Talk,", ["Sera"], both), null);
  const blow = '"For the Dawn!" cries Sera, and her mace takes the goblin in the shoulder. It reels.';
  assert.equal(cut(blow, "For the Dawn!"), blow);
});

// The reply's passage is read once for what changes hands (item-claims.ts).
// A cut changed the passage, the turn's end took it for one no read had
// covered, and the reader was called again: one more call on every such turn.
await test("A cut line costs no second read of the passage", async () => {
  const before = model.itemRequests.length;
  await turn("Sera sieht zur Tür.", "Der Wind rüttelt an den Läden. Im Hof bellt ein Hund.", []);
  const plain = model.itemRequests.length - before;
  const message = await turn(
    "Sera horcht an der Tür.",
    "Im Flur bleibt es still. Sera nickt grimmig. „Wir brechen sofort auf.“ Irgendwo tropft Wasser.",
    [{ kind: "speaker", ref: sera.id, quote: "Wir brechen sofort auf." }],
  );
  assert.doesNotMatch(message?.content ?? "", /Wir brechen sofort auf/);
  assert.equal(model.itemRequests.length - before - plain, plain, "the cut passage was read again");
});

// The scripted model's server is closed, or the suite never exits when it is
// run as the plain Node program it is.
model.close();
world.close();
await finish();
