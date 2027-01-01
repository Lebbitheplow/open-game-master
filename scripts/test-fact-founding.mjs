// Who someone is outlasts the news about them (src/lib/dm/fact-logic.ts
// foundingFactKept, src/lib/db/facts.ts recordExtractedFacts), and the facts
// on file about who a moment names reach the prompt when the fact sheet left
// them out (prompt.ts). The facts are a campaign's own records (2026-12-26):
// "Vesh is Maerin's apprentice ..." was retired by a line of news, and the
// story then told the desk Vesh "watched Maerin's apprentice carry books out
// of".
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-fact-founding");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
const { listActiveFacts, recordExtractedFacts } = await import("../src/lib/db/facts.ts");
const ilvane = world.addHero({ name: "Ilvane", class: "wizard", level: 2 });

const IS = "Vesh is Maerin's apprentice who has lived alone in the drowned quarter for 111 days since the water took the street.";
const active = (subject) => listActiveFacts(world.campaignId).filter((fact) => fact.subject === subject).map((fact) => fact.fact);

await test("News about a person retires the other news about them and leaves the fact that introduced them.", () => {
  recordExtractedFacts(world.campaignId, [{ category: "npc", subject: "Vesh", fact: IS }], "compaction");
  recordExtractedFacts(world.campaignId, [{ category: "npc", subject: "Vesh", fact: "Vesh confirmed that something stood at Maerin's door the last night she went down to the bell chamber." }], "chapter");
  assert.equal(active("vesh").length, 2, "the founding fact was retired by a line of news");
  recordExtractedFacts(world.campaignId, [{ category: "npc", subject: "Vesh", fact: "Off-screen, Vesh achieved what they were working toward: to finish the ward circle." }], "simulation");
  const now = active("vesh");
  assert.equal(now.length, 2, `the news before was not retired, or the founding fact was: ${JSON.stringify(now)}`);
  assert.ok(now.includes(IS));
  // As the party heard it, without the goal (src/lib/world/news-told-logic.ts).
  assert.ok(now.includes("Vesh is said to have got what they were after."));
});

await test("An update of the founding statement itself replaces it, as before.", () => {
  recordExtractedFacts(world.campaignId, [{ category: "location", subject: "the bell", fact: "The bell beyond the gate arch fell silent, then began tolling again, slower than before." }], "chapter");
  recordExtractedFacts(world.campaignId, [{ category: "location", subject: "the bell", fact: "The bell fell silent, not paused but stopped, and stayed stopped through the party's rest." }], "chapter");
  assert.deepEqual(active("the bell"), ["The bell fell silent, not paused but stopped, and stayed stopped through the party's rest."]);
});

await test("When the fact sheet has no room for it, a fact on file about somebody the players' newest lines name is in the prompt's moment; with nobody named it is not.", async () => {
  // Six newer facts about people fill the sheet's lines for them.
  for (const name of ["Corl", "Neris", "Kell", "Sten", "Marla", "Besskara"]) {
    recordExtractedFacts(world.campaignId, [{ category: "npc", subject: name, fact: `${name} was seen on the wharf at dusk, mending a net that was not theirs to mend.` }], "chapter");
  }
  recordExtractedFacts(world.campaignId, [{ category: "npc", subject: "Vesh", fact: "Vesh said the third call is wrong in the temple's copy." }], "chapter");
  const model = await fakeModel();
  model.pointAt(world);
  const promptOf = () => model.requests.at(0)?.messages.map((message) => String(message.content ?? "")).join("\n") ?? "";
  model.script([reply({ text: "The gallery is quiet, and the water does not stir." })]);
  model.claims([]);
  await model.turn(world, "I listen at the arch.", ilvane.id, ilvane.userId);
  assert.doesNotMatch(promptOf(), /On file about who and what this moment names/);
  model.script([reply({ text: "Vesh looks up from the page and does not answer at once." })]);
  model.claims([]);
  await model.turn(world, "I ask Vesh what she remembers of the desk.", ilvane.id, ilvane.userId);
  const prompt = promptOf();
  assert.match(prompt, /On file about who and what this moment names \(canon; keep to it\):\n- vesh: Vesh is Maerin's apprentice who has lived alone in the drowned quarter for 111 days/);
  model.close();
});

world.close();
await finish();
