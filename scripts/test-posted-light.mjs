// Who carries the light, who sees by it, and what it costs (full epic run
// 2027-01-01, #26, #27 and B18): Hedda's "I light a torch" lit Fen's, Fen swam
// with a torch in his hand, a hero without darkvision read the ledgers of a
// black room, and dim water cost a check made by touch and by ear.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-posted-light");
const { keepsDark, lightLit, magicLightHeld, otherSense } = await import("../src/lib/dm/light-words.ts");
const { darkTold, inTheDarkWords, offBoardLight } = await import("../src/lib/dm/notice-logic.ts");
const { sightInTheDark } = await import("../src/lib/dm/place-light.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");

const party = [{ id: "h", name: "Hedda Karrow" }, { id: "f", name: "Fen Oakapple" }];

await test("A post that lights a torch lights its writer's, or the one it names.", () => {
  for (const [post, light] of [
    ["I light a torch, take it in my off hand with the handaxe ready, and go first.", { id: "h", light: "torch" }],
    ["I light one candle, keep it shaded below the windows.", { id: "h", light: "candle" }],
    ["I relight Fen's torch with Prestidigitation and keep close behind him.", { id: "f", light: "torch" }],
    ["\"Light a torch, Fen.\" I wait.", null],
    ["I don't light a torch yet.", null],
    ["I cast Prestidigitation to light a candle-sized glow on my ring.", null],
    ["I hold the torch high.", null],
    // Asked, planned or another's to do: nothing burns yet.
    ["Should I light a torch?", null],
    ["I could light a torch.", null],
    ["If it gets dark I light a torch.", null],
    ["I light a torch if the lamp dies.", null],
    ["I get ready to light a torch.", null],
    ["I ask Fen to light a torch.", null],
    ["I wait for Fen to light a lantern.", null],
    ["I can see nothing in here, so I light a torch.", { id: "h", light: "torch" }],
    ["I stop on the stair to light a torch. Is anyone down there?", { id: "h", light: "torch" }],
    ["I light a torch and see if the door is barred.", { id: "h", light: "torch" }],
  ]) assert.deepEqual(lightLit(post, party, "h"), light, post);
});

await test("A hero in the water or out of sight is handed no light; a tidy reader is.", () => {
  for (const post of [
    "I slip into the water and swim through the gap, mostly under the water where I can breathe.",
    "I tie my rope round my middle and dive under the boat.",
    "I creep to the shutters to look and listen.",
    "I hide with the others and ready Faerie Fire.",
    "I stay low by the bells and run my own rope through their lines.",
  ]) assert.equal(keepsDark(post), true, post);
  for (const post of [
    "I unpin the hidden sheet and read it under the lantern.",
    "While Brand reads, I look over the side for the coal pier, and how far a swim it'd be.",
    "I look for a marker. People hide things where the water can't collect them.",
    "\"Hide!\" I shout, and stand where I am.",
    "I don't sneak, I walk up to the door.",
  ]) assert.equal(keepsDark(post), false, post);
});

await test("A glow made by magic is a light until somebody puts it out.", () => {
  const glow = "I cast Prestidigitation to light a candle-sized glow on my ring and go down after Hedda.";
  assert.equal(magicLightHeld([glow, "I watch the door."]), true);
  assert.equal(magicLightHeld([glow, "I snuff the light and hold still."]), false);
  assert.equal(magicLightHeld(["I hold my ring light forward and watch past Fen."]), true);
  assert.equal(magicLightHeld(["I cast Shield.", "\"Hold your light up!\""]), false);
  assert.equal(magicLightHeld(["Could I cast Light on my shield?"]), false);
});

await test("Dark is told by who stands in it, and a lamp far off does not lift it.", () => {
  for (const dark of [
    "Just then the lantern goes out. The engine stalls, and everyone aboard stands in the dark with nowhere to go.",
    "Desks stand in rows. No lamp burns anywhere. The lamp has turned away. Who goes in first?",
    "The last torch dies, and the cellar is pitch black.",
  ]) assert.equal(darkTold(dark, "english"), true, dark);
  for (const light of [
    "No lamp burns anywhere. Then Hedda's torch catches, and the room jumps out at you.",
    "Jory grins at nothing in the dark, then holds still behind the skiff.",
    "The open door leads into darkness.",
    "The water below is pitch black.",
    "The sun is high over the quay.",
  ]) assert.equal(darkTold(light, "english"), false, light);
  assert.equal(darkTold("No lamp burns anywhere.", "french"), false);
});

await test("A house nailed shut is dark; one with a lamp in it, or a lit inn, is not.", () => {
  const noon = { daylight: "bright" };
  const sky = { minute: 720, sun: { sunrise: 6, sunset: 18 } };
  const read = (description) => offBoardLight({ sky, place: { scene: "keep", name: "The entry room", description }, language: "english", ...noon });
  assert.equal(read("Rows of clerk's desks. The double doors are nailed shut from within."), "dark");
  assert.equal(read("Rows of desks. The back door is nailed shut, and a lamp burns on the counter."), "bright");
  assert.equal(read("Rows of clerk's desks under a sagging ceiling."), "bright");
});

await test("The line says once who sees and who is blind.", () => {
  assert.equal(
    inTheDarkWords({ blind: ["Fen"], darkvision: [{ name: "Vesper", feet: 60 }, { name: "Jory", feet: 60 }], clear: [] }),
    " Nothing is lit here: Vesper and Jory see 60 feet by darkvision, as in dim light and only in shades of grey; Fen sees nothing. Give Fen only what they hear, smell and touch, or light it first (use_item on a torch or lantern).",
  );
  const all = inTheDarkWords({ blind: [], darkvision: [{ name: "Vesper", feet: 120 }], clear: [] });
  assert.match(all, /Vesper sees 120 feet by darkvision/);
  assert.doesNotMatch(all, /light it first/);
});

await test("A check by ear or by touch names its sense in its own reason.", () => {
  assert.equal(otherSense("feel which way the current pulls under the keel"), "touch");
  assert.equal(otherSense("listen for bells across the water"), "hearing");
  assert.equal(otherSense("search the desk for letters"), null);
  assert.equal(otherSense("look round the hall"), null);
});

const model = await fakeModel();
const TORCHES = [{ name: "Torch", qty: 3 }];

async function cave(equipment = TORCHES, orc = false) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const hedda = world.addHero({ name: "Hedda", class: "fighter", level: 3, maxHp: 30, race: orc ? "half-orc" : "human", equipment });
  const fen = world.addHero({ name: "Fen", class: "ranger", level: 3, maxHp: 30, race: "human", equipment });
  assert.equal((await world.invoke("move_party", { name: "The Sea Cave", scene: "cave", visionClear: false, layoutDescription: "A low wet cave." })).ok, true);
  return { world, hedda, fen };
}
const lit = (world, hero) => world.sheet(hero.id).equipment.some((item) => item.litAt !== undefined);
const post = (world, hero, content) =>
  insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "player", userId: hero.userId, characterId: hero.id, content });

await test("The torch a post lights burns before the storyteller speaks, and its own call for it does not put it out.", async () => {
  const { world, hedda, fen } = await cave();
  model.script([
    reply({ calls: [call("use_item", { characterId: hedda.id, item: "Torch" }), call("request_roll", { characterId: hedda.id, kind: "skill_check", skill: "perception", by: "sight", dc: 10 })] }),
    reply({ text: "The torchlight finds old scratches on the wall." }),
  ]);
  await model.turn(world, "I light a torch and go first.", hedda.id, hedda.userId);
  const [used, roll] = model.results(model.requests[1]).map((row) => row.result);
  assert.equal(used.lit, true, JSON.stringify(used));
  assert.match(used.applied, /lit already/);
  assert.notEqual(roll.autoFailed, true, roll.note);
  assert.equal(lit(world, hedda), true, "the torch went out again");
  assert.equal(lit(world, fen), false, "nobody else's was lit");
});

await test("No torch is put in the hand of a swimmer, and the next hero's is lit instead.", async () => {
  const { world, hedda, fen } = await cave();
  post(world, hedda, "I swim on ahead down the channel, head under where it's deep.");
  await world.invoke("pass_time", { amount: 10, unit: "minutes" });
  assert.equal(lit(world, hedda), false, "the swimmer holds a torch");
  assert.equal(lit(world, fen), true);
});

await test("Nobody's torch is lit beside a glow made by magic.", async () => {
  const { world, hedda, fen } = await cave();
  post(world, hedda, "I cast Light on my shield and lead the way.");
  await world.invoke("pass_time", { amount: 10, unit: "minutes" });
  assert.equal(lit(world, hedda) || lit(world, fen), false);
  assert.equal(sightInTheDark(world.campaignId), null, "nobody is blind beside it");
});

await test("A dark cave tells who sees by darkvision and who is blind.", async () => {
  const { world } = await cave([], true);
  assert.deepEqual(sightInTheDark(world.campaignId), { blind: ["Fen"], darkvision: [{ name: "Hedda", feet: 60 }], clear: [] });
});

await test("In dim light a check by ear or touch rolls without disadvantage, and one by sight with it.", async () => {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const fen = world.addHero({ name: "Fen", class: "ranger", level: 3, maxHp: 30, race: "half-orc" });
  await world.invoke("move_party", { name: "The Sea Cave", scene: "cave", visionClear: false, layoutDescription: "A low wet cave." });
  const check = (reason) => call("request_roll", { characterId: fen.id, kind: "skill_check", skill: "perception", dc: 10, reason });
  const rolled = async (reason) => {
    model.script([reply({ calls: [check(reason)] }), reply({ text: "The current pulls east." })]);
    await model.turn(world, `I go down the line to ${reason}.`, fen.id, fen.userId);
    return model.results(model.requests[1]).at(-1).result;
  };
  const seen = JSON.stringify(await rolled("look for marks on the far wall"));
  assert.match(seen, /disadvantage/i, seen);
  const felt = JSON.stringify(await rolled("feel which way the current pulls"));
  assert.match(felt, /by touch and smell, with no disadvantage/, felt);
  const heard = JSON.stringify(await rolled("listen for bells down the channel"));
  assert.match(heard, /by hearing, with no disadvantage/, heard);
});

finish();
