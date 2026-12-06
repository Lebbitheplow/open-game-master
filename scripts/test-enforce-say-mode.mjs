import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, fakeModel, call, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-say-mode");
const world = await openWorld({ gameSettings: { tableLanguage: "german", ttsEnabled: false } });
const ai = await aiEngine(world);
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const hero = world.addHero({ name: "Arin", abilities: { str: 14, cha: 16 } });
await world.invoke("set_npc", { name: "Lina", gender: "Female" });

function scene(content, speaking = true, direction = "") {
  world.say("dm", "Only an opening in the ice is visible. No anchor is established. Lina waits.");
  insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "player",
    userId: hero.userId, characterId: hero.id, content, ...(speaking ? { speechOnly: true } : {}) });
  if (direction) world.say("system", "[Party lead direction] " + direction);
  ai.fresh();
}
const roll = (skill) => ai.invoke("request_roll", { characterId: hero.id, kind: "skill_check", skill, difficulty: "moderate" });
const count = () => listRecentRolls(world.campaignId, 50).length;

await test("An informal Say question gives no permission to climb or sway the party", async () => {
  scene('"habt ihr ne idee wie wir da hoch kommen ich hab nen seil aber ..."');
  const before = count();
  for (const skill of ["Athletics", "Perception", "persuasion"]) {
    const out = await roll(skill);
    assert.match(out.error ?? out.result?.error ?? "", /Say mode|no one, so nothing was rolled|nothing was rolled/i, skill);
  }
  assert.equal(count(), before);
});

await test("A real social attempt in Say can request Persuasion", async () => {
  scene('"Lina, lass uns bitte durch. Wir haben die Händler am Tor gerettet und brauchen deine Hilfe."');
  const before = count();
  world.dice(16);
  const out = await roll("persuasion");
  assert.equal(out.ok, true, out.error);
  assert.equal(count(), before + 1);
});

await test("A declared action outside Say still rolls", async () => {
  scene("Ich klettere am gesicherten Seil hinauf.", false);
  const before = count();
  world.dice(15);
  const out = await roll("athletics");
  assert.equal(out.ok, true, out.error);
  assert.equal(count(), before + 1);
});

await test("An explicit party-lead instruction is not treated as an unanswered Say line", async () => {
  scene('"Sollen wir hoch?"', true, "Arin klettert am gesicherten Seil hinauf.");
  const before = count();
  world.dice(15);
  assert.equal((await roll("athletics")).ok, true);
  assert.equal(count(), before + 1);
});

const second = world.addHero({ name: "Borin", abilities: { str: 14 } });

function secondLine(content, speechOnly) {
  return insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId),
    authorType: "player", userId: second.userId, characterId: second.id, content, speechOnly });
}

await test("Two different players speaking in the same turn do not volunteer a group check", async () => {
  scene('"habt ihr ne idee wie wir da hoch kommen ich hab nen seil aber ..."');
  secondLine('"Ich würde gern wissen, ob das Eis trägt."', true);
  ai.fresh();
  const before = count();
  const out = await ai.invoke("group_check", { characterIds: [hero.id, second.id], skill: "athletics", dc: 15 });
  assert.match(out.error ?? out.result?.error ?? "", /Say mode/);
  assert.equal(count(), before);
});

await test("A second player's Act can roll without enlisting the speaker", async () => {
  scene('"habt ihr ne idee wie wir da hoch kommen ich hab nen seil aber ..."');
  secondLine("Ich klettere am gesicherten Seil hinauf.", false);
  ai.fresh();
  const before = count();
  const forSpeaker = await roll("athletics");
  assert.match(forSpeaker.error ?? forSpeaker.result?.error ?? "", /Say mode/);
  const group = await ai.invoke("group_check", { characterIds: [hero.id, second.id], skill: "athletics", dc: 15 });
  assert.match(group.error ?? group.result?.error ?? "", /Say mode/);
  assert.equal(count(), before);
  world.dice(16);
  const forClimber = await ai.invoke("request_roll", { characterId: second.id, kind: "skill_check", skill: "athletics", difficulty: "moderate" });
  assert.equal(forClimber.ok, true, forClimber.error);
  assert.equal(count(), before + 1);
});

await test("A scripted Say turn may answer but cannot throw the rope or invent a secure anchor as a result", async () => {
  const model = await fakeModel();
  try {
    model.pointAt(world);
    world.say("dm", "Only an opening in the ice is visible. No anchor is established. Lina waits.");
    const deed = "Arin wirft das Seil hoch und befestigt es sicher am Eis.";
    const safe = "Lina rät, zuerst einen Befestigungspunkt zu suchen. Ob das Eis trägt, weiß sie nicht.";
    model.script([
      reply({ calls: [call("request_roll", { characterId: hero.id, kind: "skill_check", skill: "athletics", difficulty: "moderate" })] }),
      reply({ text: deed }),
      reply({ text: safe }),
    ]);
    model.claims([{ for: "say_deed", claims: [{ kind: "say_deed", quote: deed }] }]);
    const before = count();
    const message = await model.turn(world, '"habt ihr ne idee wie wir da hoch kommen ich hab nen seil aber ..."', hero.id, hero.userId, { speechOnly: true });
    assert.ok(message, "a conversation should still have an answer");
    assert.equal(count(), before);
    assert.doesNotMatch(message.content, /Arin wirft|befestigt es sicher/);
    assert.match(message.content, /Befestigungspunkt|keine Handlung/);
  } finally { model.close(); }
});

world.close();
finish();
