// What an epic's plan does at a table (arc run 2027-01-01), against the
// database and a scripted model: a page of backstory made into facts once for
// the planners, the company asked about at a chapter's end, and a
// re-plotted part that is against somebody who stands until its last act.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-epic-plan-table");
const { arcUpkeepSteps } = await import("../src/lib/dm/arc.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { patchSheet } = await import("../src/lib/db/sheets.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { getNpcByName, markNpcMet, setNpcAttitude, setNpcState, upsertNpc } = await import("../src/lib/db/npcs.ts");

const { describeSheet } = await import("../src/lib/dm/prompt.ts");

const model = await fakeModel();
const text = (value) => JSON.stringify(value);
const step = (kind, words) => ({ kind, text: words, done: false });
const ARC = () =>
  normalizeStoryArc({
    premise: "Islands go missing from the charts.",
    stakes: "The rest of them.",
    antagonist: "Harbourmaster Teague, who sells the passes",
    finale: "Teague is faced.",
    beats: [
      { act: 1, text: "The ferry crosses.", status: "done", waypoints: [step("place", "Candlewick quay")] },
      { act: 1, text: "The custom-house is searched.", status: "active", waypoints: [step("place", "The custom-house")] },
    ],
    saga: {
      title: "The Ferry to Candlewick", plannedActs: 2, sagaIndex: 1, priorSagas: [],
      finaleBoss: { name: "Harbourmaster Teague", detail: "" },
      sketches: [
        { act: 1, milestone: "The custom-house opens", place: "Candlewick", boss: null, allies: [], hooks: [], status: "detailed" },
        { act: 2, milestone: "Teague is faced", place: "Threepenny", boss: { name: "Harbourmaster Teague", detail: "" }, allies: [], hooks: [], status: "sketch" },
      ],
    },
    cast: [{ name: "Corporal Brand", role: "harbour guard", agenda: "his pension" }],
    events: [{ kind: "ally", name: "The Crossing", detail: "A boat offers passage", trigger: "at the quay", actHint: 1 }],
    subArcs: [],
  });
const NOTHING = { beatsDone: [], beatsSkipped: [], beatAnnotations: [], beatRewrites: [], activeBeat: null, subArcUpdates: [], newSubArcs: [], eventsFired: [], eventsDropped: [], newEvents: [], castUpdates: [], newCast: [], sketchUpdates: [], worldArcUpdates: [] };
const PAGE =
  "Ilsabet Thorne grew up in the salt town of Morrow, the youngest of a cooper's children, and she remembers the smell of wet oak better than she remembers her mother's voice. She learned her letters from Brother Aldous at the chapel of Saint Merrin, who let her read the forbidden ledgers by candle when the others slept. When she was 14 the reeve Corwin Vane burned the cooperage for a debt her father had already paid. She walked nine days through the winter with nothing but a hoop iron and a grudge, and she has kept both. Years afterwards she heard that her brother Tobin had taken the reeve's coin and wears his badge now.";
const FACTS = ["Ilsabet Thorne is a cooper's youngest child from the salt town of Morrow.", "Brother Aldous of the chapel of Saint Merrin taught her letters from forbidden ledgers.", "When she was 14 the reeve Corwin Vane burned the cooperage for a debt her father had already paid.", "Her brother Tobin took the reeve's coin and wears his badge now."];
const said = (request) => request.messages.map((message) => String(message.content)).join("\n");

async function table() {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const hero = world.addHero({ name: "Ilsabet Thorne", class: "fighter", level: 2 });
  setStoryArc(world.campaignId, ARC());
  return { world, hero };
}
// One chapter's close, as far as the read of what it changed.
async function close(world, replies, summary) {
  model.script(replies.map((entry) => reply({ text: text(entry) })));
  await arcUpkeepSteps(world.campaignId, { index: 1, title: "The Crossing", summary, highlights: [] })[0]();
  return [...model.requests];
}

await test("A page of backstory is made into facts once, at a chapter's end, for whoever plans; the GM reads the page whole.", async () => {
  const { world, hero } = await table();
  patchSheet(hero.id, { backstory: PAGE });
  const asked = await close(world, [{ heroes: [{ name: "Ilsabet Thorne", facts: FACTS }] }, NOTHING], "The ferry crossed.");
  assert.equal(asked.length, 2, asked.map((request) => said(request).slice(0, 90)).join(" | "));
  assert.match(said(asked[0]), /You shorten the backstories/);
  assert.deepEqual(world.campaign().storyArc.heroFacts.map((entry) => entry.facts), [FACTS]);
  const again = await close(world, [NOTHING], "The quay was searched.");
  assert.equal(again.length, 1, "they are written once");
  model.script([reply({ text: "The fog sits low on the quay, and a bell counts somewhere inside it." })]);
  await model.turn(world, "I look about.", hero.id, hero.userId);
  const told = said(model.requests.at(-1));
  assert.ok(told.includes(PAGE), "every word their player wrote (issue 429)");
  assert.doesNotMatch(told, /Her brother Tobin took the reeve's coin/, "and no second telling beside it");
  const line = (options) => describeSheet(world.sheet(hero.id), "Kim", options).split("\n").find((entry) => entry.startsWith("  Backstory:"));
  const { heroFacts } = world.campaign().storyArc;
  assert.ok(line({ compact: true, heroFacts }).startsWith(`  Backstory: ${FACTS[0]} ${FACTS[1]}`), "where the prompt is short of room, its facts stand for its first lines");
  world.close();
});

await test("At a chapter's end whoever stayed behind no longer travels with the party, and the crew that came along is where the party is.", async () => {
  const { world } = await table();
  const person = (name, location, more = {}) => {
    const npc = upsertNpc({ campaignId: world.campaignId, name, attitude: "friendly", location });
    markNpcMet(npc.id);
    setNpcState(npc.id, { ...npc.state, ...more });
    return () => getNpcByName(world.campaignId, name);
  };
  const vane = person("Mate Vane", "The Second Chance");
  const nell = person("Nell Harrow", "The Second Chance", { withParty: true });
  const wendel = person("Wendel Ash", "The Second Chance", { withParty: true });
  const pell = person("Pell Ruddy", "The Second Chance", { withParty: true });
  const agent = person("Oswin Tarr", "The Second Chance", { withParty: true, custody: "captive", heldBy: "Ilsabet Thorne" });
  const brand = person("Corporal Brand", "Candlewick quay");
  const foe = person("Salt Kessla", "The Grey Passage");
  setNpcAttitude(foe().id, "hostile", "");
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Threepenny quay" });
  const company = [
    { name: "Mate Vane", with: true, where: "" },
    { name: "Nell Harrow", with: false, where: "Her lane in Candlewick" },
    { name: "Wendel Ash", with: false, where: "" },
    { name: "Oswin Tarr", with: false, where: "the lock-up" },
    { name: "Corporal Brand", with: true, where: "" },
    { name: "Salt Kessla", with: true, where: "" },
    { name: "Pell Ruddy", with: false, where: "Candlewick" },
    { name: "Somebody Else", with: true, where: "" },
  ];
  const [asked] = await close(world, [{ ...NOTHING, company }], "The Second Chance made Threepenny by dusk. Mate Vane and the crew tied up. Nell Harrow had kissed them goodbye in her lane, and Wendel Ash coughed. Salt Kessla watched from the Grey Passage.");
  assert.match(said(asked), /Travelling with the party, as the record has it: (?=.*Nell Harrow)(?=.*Wendel Ash).*\./);
  assert.equal(vane().location, "Threepenny quay", "the crew is not left behind in the last port");
  assert.equal(vane().state.withParty, false, "and is not made to fight ashore");
  assert.deepEqual([nell().state.withParty, nell().location], [false, "Her lane in Candlewick"]);
  assert.equal(wendel().state.withParty, true, "an answer that cannot say where somebody stayed changes nothing");
  assert.equal(pell().state.withParty, true, "and neither does one about somebody the chapter never named");
  assert.equal(agent().state.withParty, true, "a prisoner's keeper is on their own record");
  assert.equal(brand().location, "Candlewick quay", "the chapter never named him");
  assert.equal(foe().location, "The Grey Passage");
  world.close();
});

model.close();
finish();
