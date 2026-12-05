import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { getClock } = await import("../src/lib/db/clock.ts");
const { getCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { readRitualOutcomes, sharedRitualOutcomes } = await import("../src/lib/dm/ritual-outcome.ts");
const { test, finish } = suite("test-enforce-ritual-outcomes");
const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: "german" } });
const model = await fakeModel();
await model.pointAt(world);
const hero = world.addHero({ name: "Avery", level: 1 });
const joined = await world.invoke("add_companion", {
  name: "Rowan", class: "wizard", race: "human", gender: "Unknown", level: 1, personality: "Careful", kind: "party",
});
assert.equal(joined.ok, true, joined.error);
const id = joined.result.characterId;
const sheet = world.sheet(id);
world.patch(id, {
  spellcasting: { ...sheet.spellcasting, known: ["Detect Magic", "Mage Armor", "Alarm"],
    prepared: ["Detect Magic", "Mage Armor"], spellbook: ["Detect Magic", "Mage Armor", "Alarm"],
    slots: { 1: { max: 2, used: 0 } } },
});
const used = () => world.sheet(id).spellcasting.slots[1].used;
const clock = () => getClock(world.campaignId).instant;
const cast = (spell) => call("use_spell_slot", { characterId: id, spell, ritual: true });
const message = () => listRecentMessages(world.campaignId, 20).findLast((entry) => entry.authorType === "dm");

try {
  await test("Capability question stays dialogue even if the narrator attempts the cast", async () => {
    const start = clock();
    model.script([
      reply({ calls: [cast("Detect Magic")] }),
      reply({ text: "Rowan sagt: „Ja, als Ritual oder mit einem Zauberplatz.“" }),
    ]);
    await model.turn(world, "Hey Rowan, kannst du Detect Magic?", hero.id, hero.userId);
    assert.match(message().content, /als Ritual oder mit einem Zauberplatz/i);
    assert.equal(message().ritualOutcomes, undefined);
    assert.equal(clock(), start);
    assert.equal(used(), 0);
  });

  await test("Completed ritual is stored with engine minutes and no slot use", async () => {
    const start = clock();
    model.script([
      reply({ calls: [cast("Detect Magic")] }),
      reply({ text: "Rowan streicht Kreide über den rauen Stein. Ihr wartet, bis das Licht nachlässt." }),
    ]);
    await model.turn(world, "Rowan, bitte wirke Detect Magic als Ritual.", hero.id, hero.userId);
    assert.equal(clock() - start, 10);
    assert.equal(used(), 0);
    assert.deepEqual(getCampaignMessage(message().id).ritualOutcomes, [
      { kind: "ritual-completed", casterId: id, caster: "Rowan", spell: "Detect Magic", minutes: 10 },
    ]);
  });

  await test("Rules rejection is not a completion, spends nothing in this case, and survives reload", async () => {
    const start = clock();
    model.script([
      reply({ calls: [cast("Mage Armor")] }),
      reply({ text: "Rowan schüttelt den Kopf. „Dafür bräuchte ich einen Zauberplatz.“" }),
    ]);
    await model.turn(world, "Rowan, bitte wirke Mage Armor als Ritual.", hero.id, hero.userId);
    assert.equal(clock(), start);
    assert.equal(used(), 0);
    assert.deepEqual(getCampaignMessage(message().id).ritualOutcomes, [
      { kind: "ritual-refused", casterId: id, caster: "Rowan", spell: "Mage Armor" },
    ]);
  });

  await test("Spell casting time is measured; a one-minute spell is an eleven-minute ritual", async () => {
    const start = clock();
    model.script([
      reply({ calls: [cast("Alarm")] }),
      reply({ text: "Rowan legt die letzte Schnur an die Schwelle und richtet sich auf." }),
    ]);
    await model.turn(world, "Rowan, bitte wirke Alarm als Ritual.", hero.id, hero.userId);
    assert.equal(clock() - start, 11);
    assert.equal(used(), 0);
    assert.equal(message().ritualOutcomes[0].minutes, 11);
  });

  await test("Rejects fake, private, incomplete and malformed receipts; retry then success is not a failure", () => {
    const common = { casterId: id, caster: "Rowan", spell: "Detect Magic" };
    const refusal = { name: "use_spell_slot", result: { error: "Cannot cast", refused: "rules", ritualOutcome: { kind: "ritual-refused", ...common } } };
    const success = { name: "use_spell_slot", result: { ok: true, ritualOutcome: { kind: "ritual-completed", ...common, minutes: 10 } } };
    const visible = new Set([id]);
    const scope = { publicInput: true, playerWhispers: false, splitParty: false };
    const collect = (calls, option = {}) => sharedRitualOutcomes(calls, visible, { ...scope, ...option });
    assert.deepEqual(collect([refusal, success]), [success.result.ritualOutcome]);
    assert.deepEqual(collect([{ ...success, name: "say" }]), []);
    assert.deepEqual(collect([{ ...success, result: { ...success.result, dryRun: true } }]), []);
    assert.deepEqual(collect([{ ...success, result: { ok: true, starting: true, ritual: true } }]), []);
    assert.deepEqual(collect([success, { name: "send_whisper", result: { ok: true } }]), []);
    assert.deepEqual(collect([success], { playerWhispers: true }), []);
    assert.deepEqual(collect([success], { splitParty: true }), []);
    assert.deepEqual(collect([success], { publicInput: false }), []);
    assert.deepEqual(sharedRitualOutcomes([success], new Set(), scope), []);
    assert.deepEqual(readRitualOutcomes([{ ...success.result.ritualOutcome, minutes: -2 }, "Ritual completed", null]), []);
  });
} finally {
  await model.close();
  world.close();
}
finish();
