// What the story hands over is on a sheet, whole, as the arc run of
// 2026-12-28 broke it:
//   #25 a thing with a long name lost the end of it mid-word;
//   #65 a journal the plan wanted found and a jar a hero's own story gave them
//       were held for acts and on no sheet; a find told on a turn's last call
//       was left to a note; "copper and two silver pieces" was carried as a
//       thing.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-story-things");
const { fitItemName, namedThing } = await import("../src/lib/schemas/sheet.ts");
const { thingsSpokenOf, storyThingsText } = await import("../src/lib/dm/unsheeted-logic.ts");
const { itemRequest } = await import("../src/lib/dm/item-read-logic.ts");
const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const model = await fakeModel();

const JAR = 'a sealed glass jar with a thin blue flame inside, labelled in a quartermaster\'s hand "Tamsin Roe"';
const JOURNAL = "A dead cartographer's journal describing 'places where the old maker breathed'";
const LONG = " The wind howls through the ruined courtyard, carrying the smell of ash and old snow down from the pines.";

async function table(settings = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true, ...settings } });
  model.pointAt(world);
  const wren = world.addHero({ name: "Wren", class: "druid", level: 3, maxHp: 24, gold: 5, backstory: "Wren kept the last orchard of Halloway Oasis until its spring turned to glass. She carries one living seed from it in a clay jar.", persona: { bond: "The seed in my jar is the last of Halloway." }, equipment: [{ name: "Quarterstaff", qty: 1 }] });
  return { world, wren, pack: () => world.sheet(wren.id).equipment.map((line) => line.name) };
}
const waits = () => Array.from({ length: 3 }, (_, n) => reply({ calls: [call("pass_time", { amount: n + 1, unit: "minutes", reason: "the walk" })] }));
const notes = (world) => listActiveFacts(world.campaignId).filter((fact) => fact.subject.startsWith("unrecorded item"));

await test("a thing described at length keeps a whole name on the sheet, and the rest of the words beside it", async () => {
  assert.deepEqual(namedThing(JAR), { name: "a sealed glass jar with a thin blue flame inside", detail: JAR });
  assert.deepEqual(namedThing("Longsword"), { name: "Longsword" });
  assert.ok(fitItemName("the long and winding ledger of every lamp the Meridian Compact ever lit between here and the sea").length <= 80);
  assert.doesNotMatch(fitItemName("the long and winding ledger of every lamp the Meridian Compact ever lit between here and the sea"), /\b(?:betwee|her|se)$/);
  const { world, wren } = await table();
  const out = await world.invoke("grant_item", { characterId: wren.id, items: [{ item: JAR, tags: [] }] });
  assert.equal(out.ok, true, out.error);
  const line = world.sheet(wren.id).equipment.find((item) => /jar/.test(item.name));
  assert.deepEqual([line.name, line.detail], ["a sealed glass jar with a thin blue flame inside", JAR]);
  // The label survives the next thing that happens to the pack, and the
  // jar leaves it by the name it goes by.
  await world.invoke("grant_item", { characterId: wren.id, items: [{ item: "Torch" }] });
  assert.equal(world.sheet(wren.id).equipment.find((item) => /jar/.test(item.name)).detail, JAR);
  const gone = await world.invoke("remove_item", { characterId: wren.id, item: "a sealed glass jar with a thin blue flame inside" });
  assert.equal(gone.ok, true, gone.error);
});

await test("coin of two metals is coin, never a thing in the pack", async () => {
  const { world, wren, pack } = await table();
  for (const name of ["copper and two silver pieces", "a handful of copper and two silver"]) {
    const out = await world.invoke("grant_item", { characterId: wren.id, items: [{ item: name }] });
    assert.match(out.error ?? "", /modify_gold/, name);
  }
  const ring = await world.invoke("grant_item", { characterId: wren.id, items: [{ item: "Copper and silver ring", tags: [] }] });
  assert.equal(ring.ok, true, ring.error);
  assert.deepEqual(pack(), ["Quarterstaff", "Copper and silver ring"]);
});

await test("the read is told of a thing the plan wants found, or a hero's own story gives them, when the exchange speaks of it and no sheet holds it", async () => {
  const story = "Wren kept the last orchard of Halloway Oasis until its spring turned to glass. She carries one living seed from it in a clay jar.";
  const at = (fields) => thingsSpokenOf({ toFind: [JOURNAL], heroes: [{ name: "Wren", story, carried: ["Quarterstaff"], said: "", ...fields.hero }], narration: fields.narration }, "english");
  // The run's own exchanges.
  assert.deepEqual(at({ hero: { said: "I press both palms flat on the glass. I hold my seed jar against it too. What answers?" }, narration: "Wren holds the clay jar against the glass beside them." }), [{ owner: "Wren", text: "She carries one living seed from it in a clay jar." }]);
  assert.deepEqual(at({ hero: { said: 'Ode takes the journal with her and reads the final line aloud. "A dead man wrote this."' }, narration: "Ode comes in last with the journal in her hands." }), [{ text: JOURNAL }]);
  // Must not be asked: nothing of it named, one word only, or on a sheet already.
  assert.deepEqual(at({ hero: { said: "I look down the road." }, narration: "The dead road runs east." }), []);
  assert.deepEqual(at({ hero: { said: "I touch the glass." }, narration: "The glass is cold." }), []);
  assert.deepEqual(at({ hero: { said: "I hold my seed jar up.", carried: ["Clay seed jar", "Seed jar"] }, narration: "The jar is cold." }), []);
  assert.deepEqual(at({ hero: { said: "I read the dead man's journal.", carried: ["Dead cartographer's journal"] }, narration: "The journal says little." }), []);
  assert.equal(itemRequest({ party: [], carried: [] }, "x", "y"), itemRequest({ party: [], carried: [] }, "x", "y", ""), "an exchange that names none is read as it always was");
  assert.match(storyThingsText([{ text: JOURNAL }, { owner: "Wren", text: "a jar" }]), /On no sheet yet:\n- for the party to find: "A dead cartographer's journal.*\n- from Wren's own story: "a jar"/);
});

await test("a planned find a hero walks off with is on their sheet when the turn ends, and its step of the act is done", async () => {
  const { world, wren, pack } = await table();
  setStoryArc(world.campaignId, { premise: "The Waste wakes.", stakes: "All water.", acts: [{ title: "The Cistern", summary: "Below." }], currentAct: 1, beats: [{ act: 1, text: "Search the sub-chamber.", status: "active", waypoints: [{ kind: "item", text: JOURNAL, done: false }, { kind: "narrative", text: "The road wakes.", done: false }] }, { act: 1, text: "Follow the road east.", status: "pending" }] });
  const told = `Wren comes in last with the journal in her hands, open at its final line.${LONG}`;
  const gains = { kind: "item", who: wren.id, change: "gains", item: "the cartographer's journal", quote: "with the journal in her hands" };
  model.script([...waits(), reply({ text: told })]);
  model.items([[gains], [gains]]);
  model.looks([true]);
  await model.turn(world, 'I take the journal with me and read it. "A dead man wrote this."', wren.id, wren.userId);
  const read = model.itemRequests.map((request) => request.messages.at(-1).content.split("Item refs:")[1]).join("\n");
  assert.match(read, /On no sheet yet:\n- for the party to find: "A dead cartographer's journal/);
  assert.ok(pack().some((name) => /journal/.test(name)), pack().join(", "));
  assert.equal(notes(world).length, 0, "nothing is left for the GM to remember");
  assert.equal(world.campaign().storyArc.beats[0].waypoints[0].done, true);
});

await test("the server grants only what the hero has: an offer, coin with no amount, another hero's thing and a magic thing stay the GM's", async () => {
  const last = async (item, look, told, before) => {
    const { world, wren, pack } = await table();
    before?.(world);
    const gains = { kind: "item", who: wren.id, change: "gains", item, quote: told };
    model.script([...waits(), reply({ text: `${told}.${LONG}` })]);
    model.items([[gains], [gains]]);
    model.looks([look]);
    await model.turn(world, "I go through the packs and pocket what is worth having.", wren.id, wren.userId);
    return { pack: pack(), notes: notes(world).length };
  };
  assert.deepEqual(await last("brass tag", true, "You tuck the brass tag into your belt"), { pack: ["Quarterstaff", "brass tag"], notes: 0 });
  assert.deepEqual(await last("brass tag", false, "The guard holds the brass tag out to you"), { pack: ["Quarterstaff"], notes: 0 });
  assert.deepEqual(await last("a few old coins", true, "You scoop a few old coins from the dust"), { pack: ["Quarterstaff"], notes: 1 });
  assert.deepEqual(await last("Flame Tongue", true, "You draw the Flame Tongue from the ice"), { pack: ["Quarterstaff"], notes: 1 });
  const lent = await last("silver key", true, "You turn the silver key over in your palm", (world) => world.addHero({ name: "Isk", class: "monk", level: 3, maxHp: 20, equipment: [{ name: "Silver Key", qty: 1 }] }));
  assert.deepEqual(lent, { pack: ["Quarterstaff"], notes: 1 });
});

await finish();
