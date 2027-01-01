import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { companionRitualRequest } = await import("../src/lib/dm/slotless-cast-logic.ts");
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
// A scene out of a fight takes a few minutes by itself (src/lib/dm/scene-time.ts,
// arc run 2026-12-26 #27): what these measure is that no ritual's ten passed.
const clock = () => getClock(world.campaignId).instant;
const cast = (spell) => call("use_spell_slot", { characterId: id, spell, ritual: true });
const message = () => listRecentMessages(world.campaignId, 20).findLast((entry) => entry.authorType === "dm");

try {
  await test("Only an explicit order to the named companion can recover a ritual", () => {
    const names = ["Detect Magic", "Magie entdecken", "Détection de la magie", "Detectar magia"];
    for (const order of [
      "„Rowan, wir haben genug Zeit. Bitte wirke Magie entdecken jetzt als Ritual.“",
      "Rowan, please cast Detect Magic as a ritual.",
      "Rowan, lance Détection de la magie en rituel.",
      "Rowan, lanza Detectar magia como ritual.",
      "Rowan, wirk Magie entdecken als Ritual.",
      "Rowan, zaubere Magie entdecken als Ritual.",
      "Rowan, lancez Détection de la magie comme rituel, s'il vous plaît.",
      "Rowan, por favor lance Detectar magia como un ritual.",
    ]) assert.equal(companionRitualRequest(order, "Rowan", names), true, order);
    for (const other of [
      "Rowan, kannst du Magie entdecken als Ritual wirken?",
      "Rowan, bitte wirke Magie entdecken als Ritual?",
      "Rowan, wirke Magie entdecken als Ritual, falls es sicher ist.",
      "Rowan, wirke nicht Magie entdecken als Ritual.",
      "Rowan, wirke Magie entdecken als Ritual auf das Amulett.",
      "Rowan, wirke Magie entdecken als Ritual. Warte erst.",
      "Ash, bitte wirke Magie entdecken als Ritual.",
      "Rowan, bitte wirke Alarm als Ritual.",
      "Avery sagte: Rowan, bitte wirke Magie entdecken als Ritual.",
    ]) assert.equal(companionRitualRequest(other, "Rowan", names), false, other);
  });

  await test("Capability question stays dialogue even if the narrator attempts the cast", async () => {
    const start = clock();
    model.script([
      reply({ calls: [cast("Detect Magic")] }),
      reply({ text: "Rowan sagt: „Ja, als Ritual oder mit einem Zauberplatz.“" }),
    ]);
    await model.turn(world, "Hey Rowan, kannst du Detect Magic?", hero.id, hero.userId);
    assert.match(message().content, /als Ritual oder mit einem Zauberplatz/i);
    assert.equal(message().ritualOutcomes, undefined);
    assert.ok(clock() - start < 10, "a ritual's minutes passed");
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

  await test("An explicitly requested companion self ritual cannot complete in prose alone", async () => {
    world.patch(id, { concentratingOn: null });
    const start = clock();
    // Actual local Qwen completion, with no spell name in the narration.
    const text = "Rowan nickt und breitet das Zauberbuch aus. „Ich beginne das Ritual.“\n\nZehn Minuten vergehen, bis Rowan die Augen öffnet. „Ich spüre keine magische Aura in diesem Raum.“";
    const claim = { kind: "cast", caster: id, spell: "Detect Magic", quote: "Zehn Minuten vergehen, bis Rowan die Augen öffnet." };
    model.script([reply({ text }), reply({ text: "Rowan beendet das bestätigte Ritual nach zehn Minuten. Die Fugen bleiben still, während ihr abwartet." })]);
    model.claims(Array.from({ length: 4 }, () => ({ for: claim.quote, claims: [claim] })));
    await model.turn(world, "„Rowan, wir haben genug Zeit. Bitte wirke Magie entdecken jetzt als Ritual.“", hero.id, hero.userId);
    assert.equal(clock() - start, 10, "the ritual reported by the prose must go through the cast engine");
    assert.equal(used(), 0, "even a recovered ritual uses no slot");
    assert.equal(world.sheet(id).concentratingOn, "Detect Magic");
    assert.deepEqual(message().ritualOutcomes, [
      { kind: "ritual-completed", casterId: id, caster: "Rowan", spell: "Detect Magic", minutes: 10 },
    ]);
    const sent = [...model.requests, ...model.readerRequests].flatMap((request) => request.messages).map((entry) => String(entry.content));
    // The caster goes by the short ref the same message lists them under
    // (claims-logic.ts shortRefs).
    const asked = sent.flatMap((entry) => (entry.includes(claim.quote) ? [...entry.matchAll(/Requested ritual: \{"casterId":"(\w+)","spell":"Detect Magic"\}/g)].map((match) => [match[1], entry]) : []));
    assert.ok(asked.some(([ref, entry]) => entry.includes(`"${ref}" for Rowan`)),
      "the existing reader receives the exact ritual reference beside the nameless Qwen prose");
    assert.ok(sent.some((entry) => /ritual has now been resolved by the server/.test(entry)));
  });

  await test("A companion's narrated but unasked ritual still does not happen", async () => {
    world.patch(id, { concentratingOn: null });
    const start = clock();
    const text = "Rowan vollendet Magie entdecken. Über den leeren Buchseiten schweben winzige helle Fünkchen.";
    const claim = { kind: "cast", caster: id, spell: "Detect Magic", quote: "Rowan vollendet Magie entdecken." };
    model.script([reply({ text }), reply({ text: "Rowan erwähnt, dass er diesen Zauber kennt, und lässt sein Buch auf dem Tisch liegen." })]);
    model.claims([[claim], [claim]]);
    await model.turn(world, "„Rowan, kannst du Magie entdecken als Ritual wirken?“", hero.id, hero.userId);
    assert.ok(clock() - start < 10, "no time passes on a question");
    assert.equal(used(), 0, "nothing is spent");
    assert.equal(world.sheet(id).concentratingOn ?? null, null);
    assert.equal(message().ritualOutcomes, undefined);
  });

  await test("A named request does not cast while the companion merely prepares or refuses", async () => {
    for (const text of [
      "Rowan schlägt das Zauberbuch auf. Die Kreide liegt noch unberührt auf dem Tisch.",
      "Rowan schließt das Buch und weigert sich, das Ritual an diesem Ort zu wirken.",
    ]) {
      world.patch(id, { concentratingOn: null });
      const start = clock();
      model.script([reply({ text })]);
      model.claims([]);
      await model.turn(world, "Rowan, bitte wirke Magie entdecken als Ritual.", hero.id, hero.userId);
      assert.ok(model.readerRequests.some((request) => request.messages.some((entry) => String(entry.content).includes("This request is not evidence"))));
      assert.ok(clock() - start < 10, text);
      assert.equal(world.sheet(id).concentratingOn ?? null, null);
      assert.equal(message().ritualOutcomes, undefined);
    }
  });

  await test("Rules rejection is not a completion, spends nothing in this case, and survives reload", async () => {
    const start = clock();
    model.script([
      reply({ calls: [cast("Mage Armor")] }),
      reply({ text: "Rowan schüttelt den Kopf. „Dafür bräuchte ich einen Zauberplatz.“" }),
    ]);
    await model.turn(world, "Rowan, bitte wirke Mage Armor als Ritual.", hero.id, hero.userId);
    assert.ok(clock() - start < 10, "a ritual's minutes passed");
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

  // A ritual cast_buff lays or calls (Water Breathing, a familiar) is one the
  // server finished too; the cast guard's receipt rides its result.
  await test("A ritual that calls a familiar through cast_buff is a receipt with its whole time", async () => {
    const now = world.sheet(id);
    world.patch(id, { gold: 50, spellcasting: { ...now.spellcasting, spellbook: [...now.spellcasting.spellbook, "Find Familiar"] } });
    const start = clock();
    model.script([
      reply({ calls: [call("cast_buff", { characterId: id, spell: "Find Familiar", ritual: true, variant: "owl" })] }),
      reply({ text: "Rowan verbrennt die Kräuter in der Messingschale. Nach einer guten Stunde landet eine Eule auf seinem Arm." }),
    ]);
    await model.turn(world, "Rowan, bitte wirke Find Familiar als Ritual und ruf eine Eule.", hero.id, hero.userId);
    assert.equal(clock() - start, 70);
    assert.equal(used(), 0);
    assert.deepEqual(message().ritualOutcomes, [{ kind: "ritual-completed", casterId: id, caster: "Rowan", spell: "Find Familiar", minutes: 70 }]);
  });

  // "Revert this turn" keeps the transcript and takes the clock back: a card
  // still saying the ritual was finished would be the server saying what it
  // has undone.
  await test("A turn taken back loses its receipt with its minutes, and keeps its passage", async () => {
    const start = clock();
    model.script([
      reply({ calls: [cast("Detect Magic")] }),
      reply({ text: "Rowan zieht den Kreidekreis ein zweites Mal nach und wartet, bis das Leuchten kommt." }),
    ]);
    await model.turn(world, "Rowan, bitte wirke Detect Magic noch einmal als Ritual.", hero.id, hero.userId);
    const told = message();
    assert.equal(told.ritualOutcomes?.length, 1);
    assert.equal(clock() - start, 10);
    const revert = await world.route("campaigns/[campaignId]/audit/revert-turn");
    world.signIn(world.owner);
    const response = await revert.POST(
      new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turnId: told.dmTurnId, confirm: true }) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json().catch(() => ({}))));
    assert.equal(clock(), start, "the ritual's minutes came back");
    const after = getCampaignMessage(told.id);
    assert.equal(after.content, told.content, "what was said stays said");
    assert.equal(after.ritualOutcomes, undefined, "the receipt outlived the turn it was for");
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
