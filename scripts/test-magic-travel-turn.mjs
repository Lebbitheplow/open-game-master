// A travel spell and the move it carries, sent by the model in one reply
// (issue 1352, Phase 3). The turn runs its moves before its casts, so a
// move_party beside the Teleport that is to carry the party would walk it
// there on foot and cast the spell after; the move waits for the spell's
// result instead, and the next move_party lands where the spell takes them.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { wizard, FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-magic-travel-turn");
const { getCurrentLocation } = await import("../src/lib/db/locations.ts");

const world = await openWorld({ gameSettings: { worldSimulation: false, ttsEnabled: false, dmMode: "ai" } });
const mage = world.addHero(
  wizard(13, {
    name: "Isolde",
    // A circle's sigil known: Teleport lands on target with no die to force.
    features: [{ name: "Sigil sequence: Mirefield", source: "story" }],
    spellcasting: { prepared: ["Teleport"], slots: slotsOf(FULL_CASTER_SLOTS[12]) },
  }),
);
const model = await fakeModel();
model.pointAt(world);

await test("a move sent beside the Teleport that carries it waits for the spell, and the next move lands by it", async () => {
  assert.ok((await world.invoke("move_party", { name: "Mirefield", visionClear: false })).ok);
  assert.ok((await world.invoke("move_party", { name: "Gullhaven", visionClear: false })).ok);
  const teleport = call("use_spell_slot", { characterId: mage.id, spell: "Teleport" });
  const move = () => call("move_party", { name: "Mirefield", visionClear: false });
  model.script([
    reply({ calls: [teleport, move()] }),
    reply({ calls: [move()] }),
    reply({ text: "The air folds, and the reeds of Mirefield rise around you." }),
  ]);
  await model.turn(world, "Isolde casts Teleport to take us back to Mirefield.", mage.id, mage.userId);
  const results = model.requests.flatMap((request) => request.messages).filter((message) => message.role === "tool").map((message) => String(message.content ?? ""));
  assert.ok(results.some((content) => /waits for the travel spell/.test(content)), `the move beside the cast was not held: ${results.join("\n")}`);
  assert.ok(results.some((content) => /permanent circle/.test(content)), `the second move was not landed by the spell: ${results.join("\n")}`);
  assert.equal(getCurrentLocation(world.campaignId)?.name, "Mirefield");
  assert.equal(world.sheet(mage.id).spellcasting.slots["7"].used, 1, "Teleport was cast more or less than once");
});

model.close();
world.close();
await finish();
