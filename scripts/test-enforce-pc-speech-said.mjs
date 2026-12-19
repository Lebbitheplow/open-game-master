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
const { createSheet, markSheetAsCompanion } = await import("../src/lib/db/sheets.ts");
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

await test("A companion the GM plays speaks as the GM tells it", async () => {
  const message = await turn(
    "Sera schaut sich im Lager um.",
    "Wix grinst schief. „Hier stinkt es nach Ärger.“ Das Feuer knistert.",
    [{ kind: "speaker", ref: wix.id, quote: "Hier stinkt es nach Ärger." }],
  );
  assert.match(message?.content ?? "", /Hier stinkt es nach Ärger/);
});

await finish();
