// What a line said aloud lets the AI GM roll (PR 1264, after issue 1189).
// The Say box sends its line as speech (src/lib/dm/speech.ts spokenLine). A
// question in it rolls no climb (issue 1189), but dictation and chat write a
// question with no mark: "habt ihr ne idee wie wir da hoch kommen ich hab
// nen seil aber ..." read as no question, and the one who asked climbed. So
// when every line since the GM last spoke is only speech and the GM asks a
// deed's check (Athletics, Stealth: player-word-logic.ts deedCheck) out of a
// fight, the players' words are read once (player-word-read.ts), in every
// language, and a check for someone whose words do nothing is sent back.
//
// The rule is held narrow on purpose, and this suite holds that too:
// speech that declares the deed is the attempt; a social attempt, a look
// around, a companion told to do something, a spell asked of one, and every
// call of a fight are untouched, and a read that fails changes nothing.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, fakeModel, call, reply } from "./lib/enforce-narrator.mjs";
import { fightDummies } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-enforce-say-mode");
const world = await openWorld({ gameSettings: { tableLanguage: "german", ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const ai = await aiEngine(world);
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allocateSeq, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { spokenLine } = await import("../src/lib/dm/speech.ts");
const hero = world.addHero({ name: "Arin", abilities: { str: 14, cha: 16 } });
await world.invoke("set_npc", { name: "Lina", gender: "Female" });

const post = (sheet, content) =>
  insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "player", userId: sheet.userId, characterId: sheet.id, content });
// The GM's passage, then one player's line: said (the Say box) or done.
function scene(content, { said = true, direction = "", reading } = {}) {
  world.say("dm", "Only an opening in the ice is visible. No anchor is established. Lina waits.");
  post(hero, said ? spokenLine(content) : content);
  if (direction) world.say("system", "[Party lead direction] " + direction);
  model.words(reading ? [reading] : []);
  ai.fresh();
}
const NO_DEED = { acts: false, holds: false, declines: false, ends: false };
const DEED = { ...NO_DEED, acts: true };
const roll = (skill, sheet = hero) => ai.invoke("request_roll", { characterId: sheet.id, kind: "skill_check", skill, difficulty: "moderate" });
const count = () => listRecentRolls(world.campaignId, 80).length;
const errorOf = (out) => out.error ?? out.result?.error ?? "";

await test("A question said with no question mark rolls no climb for the one who asked", async () => {
  scene("habt ihr ne idee wie wir da hoch kommen ich hab nen seil aber ...", { reading: NO_DEED });
  const before = count();
  assert.match(errorOf(await roll("athletics")), /only spoke in character.*nothing was rolled/);
  assert.match(errorOf(await ai.invoke("group_check", { characterIds: [hero.id], skill: "athletics", dc: 15 })), /only spoke in character/);
  assert.equal(count(), before, "a deed was rolled for someone who only spoke");
  assert.equal(model.wordRequests.length, 1, "the words are read once and the reading kept");
  // What reads the world for an answer stays open, as it is to a question.
  world.dice(12);
  const look = await roll("perception");
  assert.equal(look.ok, true, look.error);
});

await test("Speech that says the character does it is the attempt, and is rolled", async () => {
  scene("Gut, dann klettere ich jetzt am Seil hoch.", { reading: DEED });
  const before = count();
  world.dice(15);
  const out = await roll("athletics");
  assert.equal(out.ok, true, out.error);
  assert.equal(count(), before + 1);
});

await test("A read that fails changes nothing: the check goes ahead as it did", async () => {
  scene("wie kommen wir da bloß hoch, das seil hält doch nie");
  world.dice(15);
  const out = await roll("athletics");
  assert.equal(out.ok, true, out.error);
});

await test("A social attempt said aloud gets its check, with no read", async () => {
  scene("Lina, lass uns bitte durch. Wir haben die Händler am Tor gerettet und brauchen deine Hilfe.");
  model.words([NO_DEED]);
  world.dice(16);
  for (const skill of ["persuasion", "insight"]) {
    const out = await roll(skill);
    assert.equal(out.ok, true, `${skill}: ${out.error}`);
  }
  assert.equal(model.wordRequests.length, 0, "a check that is no deed was read for");
});

await test("A deed typed as done, or the lead's direction, is a choice made: rolled with no read", async () => {
  scene("Ich klettere am gesicherten Seil hinauf.", { said: false });
  model.words([NO_DEED]);
  world.dice(15);
  assert.equal((await roll("athletics")).ok, true);
  scene("Sollen wir hoch?", { direction: "Arin klettert am gesicherten Seil hinauf." });
  model.words([NO_DEED]);
  world.dice(15);
  assert.equal((await roll("athletics")).ok, true);
  assert.equal(model.wordRequests.length, 0);
});

const second = world.addHero({ name: "Borin", abilities: { str: 14 } });

await test("Two players who only spoke roll no deed, and one player's deed is the table's choice", async () => {
  scene("hat jemand ne idee wie wir da hoch kommen", { reading: NO_DEED });
  post(second, spokenLine("Ich würde gern wissen, ob das Eis trägt."));
  ai.fresh();
  const before = count();
  assert.match(errorOf(await ai.invoke("group_check", { characterIds: [hero.id, second.id], skill: "athletics", dc: 15 })), /Arin and Borin's players only spoke in character/);
  assert.equal(count(), before);
  // Issue 1189's rule stands: "We climb" from one of them is everyone's choice.
  scene("und wie kommen wir da jetzt hoch", { reading: NO_DEED });
  post(second, "Wir klettern am gesicherten Seil hinauf.");
  ai.fresh();
  world.dice(15, 15);
  const group = await ai.invoke("group_check", { characterIds: [hero.id, second.id], skill: "athletics", dc: 15 });
  assert.equal(group.ok, true, group.error);
});

await test("A companion told aloud to do it is the GM's to play, and one asked aloud for a spell casts it", async () => {
  const joined = await world.invoke("add_companion", { name: "Rowan", class: "wizard", race: "human", gender: "Unknown", level: 1, personality: "Careful.", kind: "party" });
  assert.equal(joined.ok, true, joined.error);
  const rowan = world.sheet(joined.result.characterId);
  world.patch(rowan.id, { spellcasting: { ...rowan.spellcasting, known: ["Detect Magic"], prepared: ["Detect Magic"], spellbook: ["Detect Magic"], slots: { 1: { max: 2, used: 0 } } } });
  scene("Rowan, kletter bitte hoch und mach das Seil fest.", { reading: NO_DEED });
  world.dice(14);
  const climb = await roll("athletics", rowan);
  assert.equal(climb.ok, true, climb.error);
  assert.match(errorOf(await roll("athletics")), /Arin's player only spoke in character/);
  scene("Rowan, bitte wirke Detect Magic als Ritual. Wir haben Zeit.");
  const cast = await ai.invoke("use_spell_slot", { characterId: rowan.id, spell: "Detect Magic", ritual: true });
  assert.equal(cast.ok, true, cast.error);
  // And the people of the scene answer what was said: their state is the GM's.
  scene("Lina, danke für deine Hilfe.");
  const npc = await ai.invoke("set_npc", { name: "Lina", attitude: "friendly" });
  assert.doesNotMatch(errorOf(npc), /spoke in character|Say mode/);
});

await test("At an English table the first person spoken is the deed with no read, and an unmarked question is read", async () => {
  updateGameSettings(world.campaignId, { tableLanguage: "english" });
  try {
    scene("I climb up the rope.");
    model.words([NO_DEED]);
    world.dice(15);
    assert.equal((await roll("athletics")).ok, true);
    assert.equal(model.wordRequests.length, 0, "English's own first person needs no reader");
    scene("anyone got an idea how we get up there, I have a rope but ...", { reading: NO_DEED });
    assert.match(errorOf(await roll("athletics")), /only spoke in character/);
  } finally {
    updateGameSettings(world.campaignId, { tableLanguage: "german" });
  }
});

await test("A whole turn answers the question and plays nobody: the check comes back and the GM's answer stands", async () => {
  world.say("dm", "Only an opening in the ice is visible. No anchor is established. Lina waits.");
  const safe = "Lina rät, zuerst einen Befestigungspunkt zu suchen. Ob das Eis trägt, weiß sie nicht.";
  model.script([
    reply({ calls: [call("request_roll", { characterId: hero.id, kind: "skill_check", skill: "athletics", difficulty: "moderate" })] }),
    reply({ text: safe }),
  ]);
  model.words([NO_DEED]);
  const before = count();
  const message = await model.turn(world, spokenLine("hat irgendwer ne idee wie wir da rauf kommen ich hab n seil aber keinen haken"), hero.id, hero.userId);
  assert.ok(message, "a conversation still has an answer");
  assert.equal(count(), before, "the turn rolled the climb");
  assert.equal(message.content, safe);
  const told = model.requests.at(-1).messages.filter((entry) => entry.role === "tool").map((entry) => String(entry.content));
  assert.ok(told.some((text) => text.includes("only spoke in character")), told.join("\n"));
});

// The fight's own read of the words on a character's turn (prepareWordFor,
// at a table that does not play in English) may take the reading below: it
// says nothing was done, and still no check is sent back for it.
await test("In a fight a line shouted aloud holds nobody's call back", async () => {
  const [goblin] = await fightDummies(world, 1, { heroFaces: { [hero.id]: 20, [second.id]: 19 } });
  world.say("dm", "The goblin snarls.");
  post(hero, spokenLine("Komm nur her, du Wicht!"));
  model.words([NO_DEED]);
  ai.fresh();
  world.dice(15, 4);
  const blow = await ai.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: hero.id, attackName: "Scimitar" });
  assert.doesNotMatch(errorOf(blow), /spoke in character|Say mode/);
  world.dice(12);
  assert.doesNotMatch(errorOf(await roll("athletics")), /spoke in character/);
});

model.close();
world.close();
finish();
