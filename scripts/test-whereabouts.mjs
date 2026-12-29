// Where people are follows the scenes they are in (arc run 2026-12-28, #81):
// Mother Quill and the Curator were carried home and still stood "at the
// Convergence beneath the ridge" in the prompt and in the file.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-whereabouts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { getNpcById, setNpcPlace, setNpcState, upsertNpc } = await import("../src/lib/db/npcs.ts");
const { DEFAULT_NPC_STATE } = await import("../src/lib/dm/npc-state-logic.ts");
const { insertKnownLocation, setLocationParent, upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { collectCampaignData } = await import("../src/lib/export/campaign-data.ts");

async function table() {
  const world = await openWorld();
  world.addHero({ name: "Sarnivax" });
  const id = world.campaignId;
  let seq = 300;
  const says = (npc, line) =>
    insertCampaignMessage({ campaignId: id, seq: (seq += 1), authorType: "dm", content: `${npc.name} looks up. "${line}"`, speech: [{ line, speaker: { kind: "npc", id: npc.id, name: npc.name } }] });
  const person = (name, location, state) => {
    const npc = upsertNpc({ campaignId: id, name, location });
    return state ? setNpcState(npc.id, { ...DEFAULT_NPC_STATE, ...state }) : npc;
  };
  const at = (npc) => getNpcById(npc.id).location;
  return { world, id, says, person, at };
}

await test("Somebody who speaks to the party is where the party is, and brings whoever they hold", async () => {
  const { id, says, person, at } = await table();
  insertKnownLocation({ campaignId: id, name: "The Convergence" });
  upsertCurrentLocation({ campaignId: id, name: "Veydra" });
  const quill = person("Mother Quill", "The Convergence beneath the ridge");
  const held = person("The Curator", "The Convergence beneath the ridge", { custody: "captive", heldBy: "Mother Quill" });
  const silent = person("Orlai Dusk", "The Dusk-Road Yard");
  says(quill, "We are home,");
  assert.equal(at(quill), "Veydra");
  assert.equal(at(held), "Veydra", "a prisoner is where the keeper is");
  assert.equal(at(silent), "The Dusk-Road Yard");
  const ibbeth = person("Captain Ibbeth", "");
  says(ibbeth, "Nothing to report.");
  assert.equal(at(ibbeth), "Veydra", "nobody had said where");
});

await test("A better word for the same town stands, and a voice from elsewhere moves nobody", async () => {
  const { id, says, person, at } = await table();
  insertKnownLocation({ campaignId: id, name: "Veydra" });
  const inn = insertKnownLocation({ campaignId: id, name: "The Lamplit Cup" });
  setLocationParent(id, inn.id, "Veydra");
  const market = upsertCurrentLocation({ campaignId: id, name: "The Salt-Market" });
  setLocationParent(id, market.id, "Veydra");
  const keeper = person("Tamsin Roe", "behind the bar of the Lamplit Cup");
  const dead = person("Dorn", "The Ossuary", { condition: "dead" });
  const taken = person("Tilla", "The Ossuary", { custody: "captive", heldBy: "the watch" });
  says(keeper, "Fish is fresh,");
  says(dead, "Leave me,");
  says(taken, "Find me,");
  assert.deepEqual([keeper, dead, taken].map(at), ["behind the bar of the Lamplit Cup", "The Ossuary", "The Ossuary"]);
});

await test("The file of a table played before gives the place somebody last spoke in, unless the record is newer", async () => {
  const { world, id, says, person } = await table();
  insertKnownLocation({ campaignId: id, name: "The Convergence" });
  upsertCurrentLocation({ campaignId: id, name: "Veydra" });
  const quill = person("Mother Quill", "");
  says(quill, "We are home,");
  const data = () => collectCampaignData(id, { userId: world.owner.id, steersStory: true, gmCopy: true, storytellerSecrets: true, fullMap: true }).people.find((one) => one.name === "Mother Quill").whereabouts;
  // As the old record had it: written before she spoke.
  getDatabase().prepare(`UPDATE npcs SET location = 'The Convergence beneath the ridge', updated_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`).run(quill.id);
  assert.equal(data(), "Veydra");
  await new Promise((done) => setTimeout(done, 5));
  setNpcPlace(quill.id, { location: "The Convergence beneath the ridge" });
  assert.equal(data(), "The Convergence beneath the ridge");
});

finish();
