// A hero who strikes first gets the fight they asked for (src/lib/dm/
// hero-strike.ts, turn.ts). Five of 23 openings on 2026-12-31 ended their turn
// normally with no fight: an axe nobody carried, a shield nobody carried, "I
// lunge" answered "at whom?". A whole DM turn against a scripted narrator: the
// one line it reads before the story, the one correction after it, and every
// turn that is left alone.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-first-strike");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
await aiEngine(world);
const model = await fakeModel();
model.pointAt(world);
const { allocateSeq, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");

const bram = world.addHero({ name: "Bram", class: "fighter", level: 3, maxHp: 40, equipment: [{ name: "Rapier", qty: 1, equipped: true }, { name: "Torch", qty: 2 }] });
world.addHero({ name: "Cora Vane", class: "rogue", level: 3, maxHp: 30 });

const DUEL = "The ring of lanterns closes behind Bram. The captain comes on guard two paces away and waits.";
const GHOULS = "By Bram's torch the crypt stairs end in a low hall. Four ghouls lift their heads from a grave and hiss.";

function passage(content) {
  insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "dm", userId: null, characterId: null, content });
}

const asked = (request) => request.messages.filter((entry) => entry.role === "user").map((entry) => String(entry.content));
const notes = () => model.requests.flatMap(asked).filter((text) => text.startsWith("[System] An attack a player declared goes ahead"));
const corrections = () => new Set(model.requests.flatMap(asked).filter((text) => /^\[System\] Your narration leaves .+'s attack/.test(text)));

async function turn(told, line, entries, { claims = [], words = null } = {}) {
  if (world.encounter()) {
    await world.invoke("end_encounter", { outcome: "victory" });
  }
  assert.equal(world.encounter(), null, "the fight before this turn never ended");
  passage(told);
  model.claims(claims);
  model.script(entries);
  if (words) model.words(words);
  const message = await model.turn(world, line, bram.id, bram.userId);
  await settleQueue(world.campaignId);
  return message;
}
const fight = (monster = "bandit-captain", count = 1) => reply({ calls: [call("start_encounter", { enemies: [{ monster, count }], summary: "Steel is drawn" })] });
const opened = reply({ text: "Blades meet in the lantern light." });

await test("\"I lunge\" at the one foe on guard: the narrator hears whom it means before it rules", async () => {
  await turn(DUEL, "I lunge.", [fight(), opened]);
  assert.equal(notes().length > 0, true, "no line was sent");
  assert.match(notes()[0], /Bram named nobody, and it can only be the captain of your last passage/);
  assert.ok(asked(model.requests[0]).some((text) => text.startsWith("[System] An attack a player declared")), "it came after the first call");
  assert.equal(corrections().size, 0);
  assert.ok(world.encounter());
});

await test("A shield nobody carries costs the shield and not the attack", async () => {
  await turn(GHOULS, "I raise my shield and attack.", [fight("ghoul", 1), opened]);
  assert.match(notes()[0], /Bram has no shield: say so in half a sentence, and they strike with what they do carry \(Rapier\)/);
  assert.match(notes()[0], /it can only be the ghouls of your last passage/);
  // The standing rule says the same of every missing thing, in any language.
  assert.match(String(model.requests[0].messages[0].content), /only that does not happen, even if written as fact: say so in half a sentence, and the rest goes ahead with what they have/);
});

await test("An attack with what they carry at somebody named adds nothing to the prompt", async () => {
  await turn(DUEL, "I attack the captain with my rapier.", [fight(), opened]);
  assert.equal(notes().length, 0);
  assert.equal(corrections().size, 0);
});

await test("A strike the reply let come to nothing is sent back once, and the fight opens", async () => {
  const message = await turn(DUEL, "I lunge at the captain.", [
    reply({ text: "Bram lunges, but at whom? The night gives no answer." }),
    fight(),
    opened,
  ]);
  assert.equal(corrections().size, 1, "the reply was never sent back");
  assert.match([...corrections()][0], /\("I lunge at the captain\."\) with no start_encounter and no roll/);
  assert.ok(world.encounter(), "no fight opened");
  assert.doesNotMatch(message?.content ?? "", /at whom/, "the withheld words reached the table");
});

await test("The same when the reply handed the floor back with a question", async () => {
  await turn(DUEL, "I lunge!", [
    reply({ text: "Bram lunges, but at whom?", calls: [call("request_player_input", { characterIds: [bram.id], prompt: "Whom do you strike?" })] }),
    fight(),
    opened,
  ]);
  assert.equal(corrections().size, 1);
  assert.ok(world.encounter());
});

await test("It is sent once: a narrator that stands by its ruling keeps it", async () => {
  const ruling = "Bram lunges, and the blade rings on painted wood: the captain is a figure on a shooting stand.";
  const message = await turn(DUEL, "I lunge at the captain!!", [reply({ text: ruling }), reply({ text: ruling })]);
  assert.equal(corrections().size, 1);
  assert.match(message?.content ?? "", /painted wood/);
  assert.equal(model.served(), 2, "more than one call was spent on it");
  assert.equal(world.encounter(), null);
});

await test("A fight refused as a mistake and then told without one is sent back", async () => {
  await turn(DUEL, "I strike the captain.", [
    reply({ calls: [call("start_encounter", { enemies: [{ monster: "no such creature anywhere", count: 1 }], summary: "x" })] }),
    reply({ text: "Bram strikes, and the lantern light swallows the blow." }),
    fight(),
    opened,
  ]);
  assert.equal(corrections().size, 1);
  assert.ok(world.encounter());
});

await test("A fair ruling, a roll and every line that is no blow are left alone", async () => {
  for (const [told, line, text] of [
    [DUEL, "I shoot the captain.", "The captain is already gone over the wall before the string is drawn."],
    [DUEL, "I throw my rapier at the captain.", "The captain stands too far off for a thrown rapier."],
    [DUEL, "Can I attack the captain?", "You could. He is two paces away."],
    [DUEL, "I draw my rapier and wait.", "The captain smiles and waits as well."],
    [DUEL, "\"Move and I'll stab you.\"", "The captain does not move."],
    [DUEL, "If he moves, I stab him.", "He does not move."],
    [DUEL, "I kick the door behind me shut.", "The door booms shut."],
    ["Birches drip. A deer lifts its head by the stream.", "I shoot the deer for supper.", "The arrow flies true, and there is venison tonight."],
    ["The captain hands Bram a wooden sword. \"We spar to the first touch,\" the captain says.", "I swing at the captain.", "The wooden blades clack."],
    ["The hall is empty.", "I attack.", "The blade cuts only dust."],
    [DUEL, "I punch Cora.", "Cora laughs and ducks."],
  ]) {
    await turn(told, line, [reply({ text }), reply({ text: "This second call should never be asked for." })]);
    assert.equal(corrections().size, 0, `sent back: ${line} / ${text}`);
    assert.equal(model.served(), 1, `a second call for: ${line}`);
  }
});

await test("A strike told as settled takes its own correction and no second one", async () => {
  await turn(DUEL, "I stab the captain now.", [
    reply({ text: "Bram's rapier goes through the captain's shoulder, and he drops his sword." }),
    fight(),
    opened,
  ], { claims: [[{ kind: "settled", actor: bram.id, skill: "attack", quote: "Bram's rapier goes through the captain's shoulder" }]] });
  assert.equal(corrections().size, 0);
});

await test("In a fight the initiative owns the blow, and nothing here speaks", async () => {
  await turn(DUEL, "I attack the captain with my rapier, at last.", [fight(), opened]);
  assert.ok(world.encounter());
  model.script([reply({ text: "The captain circles." }), reply({ text: "The captain circles still." }), reply({ text: "Steel rings." })]);
  await model.turn(world, "I lunge.", bram.id, bram.userId);
  await settleQueue(world.campaignId);
  assert.equal(notes().length + corrections().size, 0);
  await world.invoke("end_encounter", { outcome: "victory" });
});

await test("At a German table the words are read by the reader, and only a line with a word of attacking is", async () => {
  updateGameSettings(world.campaignId, { tableLanguage: "german" });
  const DREI = "Der Hauptmann geht zwei Schritte vor dir in Stellung.";
  const no = { acts: true, holds: false };
  await turn(DREI, "Ich greife den Hauptmann an.", [reply({ text: "Die Klinge geht ins Leere." }), fight(), reply({ text: "Stahl trifft Stahl." })], { words: [{ ...no, strikes: true }] });
  assert.equal(corrections().size, 1);
  assert.ok(world.encounter());
  await turn(DREI, "Ich drohe, ihn zu schlagen.", [reply({ text: "Der Hauptmann lächelt." })], { words: [{ ...no, strikes: false }] });
  assert.equal(corrections().size, 0);
  assert.equal(model.wordRequests.length, 1);
  await turn(DREI, "Ich rede mit dem Hauptmann.", [reply({ text: "Der Hauptmann nickt." })], { words: [{ ...no, strikes: true }] });
  assert.equal(model.wordRequests.length, 0, "a line with no word of attacking was read");
  updateGameSettings(world.campaignId, { tableLanguage: "english" });
});

model.close();
world.close();
finish();
