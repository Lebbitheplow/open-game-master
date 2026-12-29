// How people take the party is what the plan and the dice said of them, one
// step at a time (arc run 2026-12-28, #19 and #20).
//   - Somebody of the plan's cast starts as the plan has them, by its own
//     word or by what the rest of it makes them: the antagonist rolled a 9 on
//     the first-meeting table and greeted the party as a friend.
//   - One refusal never makes an enemy of somebody who was none, and a check
//     won over an enemy is seen in how they stand.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-planned-people");
const world = await openWorld();
const npcs = await import("../src/lib/db/npcs.ts");
const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { normalizeStoryArc, plannedAttitude } = await import("../src/lib/dm/arc-logic.ts");
const { registerSpeakingNpc } = await import("../src/lib/dm/social-tools.ts");

const ode = world.addHero({ name: "Ode Marrash", class: "warlock", level: 5, abilities: { cha: 16 }, proficiencies: TRAINED });
const member = (id, name, role, more = {}) => ({ id, name, role, agenda: `${name}'s own ends`, status: "active", ...more });
setStoryArc(world.campaignId, normalizeStoryArc({
  version: 3,
  premise: "The lamps of the desert road go out one by one.",
  beats: [{ text: "Reach the first lamp", status: "pending", act: 1 }, { text: "Relight it", status: "pending", act: 1 }],
  acts: 1,
  finale: "",
  antagonist: "Mother Saltbright, keeper of the Fourth Lamp, who betrayed Veydra Coil",
  saga: null,
  cast: [
    member("np1", "Mother Saltbright", "keeper of the Fourth Lamp"),
    member("np2", "Veydra Coil", "sand-skiff captain"),
    member("np3", "Sergeant Thessaly", "garrison sergeant", { stance: "enemy" }),
    member("np4", "Captain Ibbeth", "garrison captain", { stance: "ally" }),
    member("np5", "Old Perrin", "well keeper", { stance: "neutral" }),
  ],
  events: [],
  subArcs: [],
  worldArcs: [],
  updatedAt: "2026-12-28T00:00:00.000Z",
}));
const npc = (name) => npcs.getNpcByName(world.campaignId, name);
const react = async (name, faces) => {
  world.dice(...faces);
  const out = await world.invoke("npc_reaction", { name, gender: "Female" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  return out.result;
};

await test("the plan's antagonist is hostile at the first meeting, whatever the dice would have said, and what they want stays a secret", async () => {
  const out = await react("Mother Saltbright", [6, 6]);
  assert.equal(out.rolled, false);
  assert.equal(out.attitude, "hostile");
  assert.equal(npc("Mother Saltbright").attitude, "hostile");
  assert.match(out.note, /Secret, what they want: Mother Saltbright's own ends\./);
  assert.ok(npc("Mother Saltbright").metAt, "the meeting was not kept");
});

await test("the plan's word on how somebody stands is what they start with; without one, and named by nothing, they are indifferent", async () => {
  assert.equal((await react("Captain Ibbeth", [1, 1])).attitude, "friendly");
  assert.equal((await react("Old Perrin", [1, 1])).attitude, "indifferent");
  assert.equal((await react("Veydra Coil", [1, 1])).attitude, "indifferent", "she is named in the antagonist's line, and is not the antagonist");
  const stranger = await react("A lamp-oil seller", [6, 6]);
  assert.equal(stranger.attitude, "friendly", "somebody the plan does not know is still rolled");
});

await test("registered or simply heard speaking, a planned enemy starts as one; an attitude sent with them is kept", async () => {
  assert.equal(registerSpeakingNpc(world.campaign(), "Sergeant Thessaly").attitude, "hostile");
  npcs.deleteNpc(npc("Sergeant Thessaly").id);
  const set = await world.invoke("set_npc", { name: "Mother Saltbright", gender: "Female", trait: "salt in her braids" });
  assert.equal(set.ok, true, set.error);
  assert.equal(npc("Mother Saltbright").attitude, "hostile", "a later note about her changed how she feels");
});

await test("a plan's bosses are enemies and an act's allies are friends, by the plan alone", () => {
  const arc = { antagonist: "", saga: { finaleBoss: { name: "The Tidefather" }, sketches: [{ boss: { name: "Warden Osk" }, allies: ["Isk Tamarin, a monk of the Compact"] }] } };
  assert.equal(plannedAttitude(arc, { name: "The Tidefather" }), "hostile");
  assert.equal(plannedAttitude(arc, { name: "Warden Osk" }), "hostile");
  assert.equal(plannedAttitude(arc, { name: "Isk Tamarin" }), "friendly");
  assert.equal(plannedAttitude(arc, { name: "Bram Quill" }), "indifferent");
  assert.equal(plannedAttitude(arc, { name: "Warden Osk", stance: "ally" }), "friendly", "the plan's own word comes first");
});

const check = async (name, face, approach = "persuade") => {
  world.dice(face);
  const out = await world.invoke("social_check", { characterId: ode.id, npc: name, approach });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  return out.result;
};

await test("one bad refusal leaves an indifferent stranger indifferent, and costs only the one who asked", async () => {
  await world.invoke("set_npc", { name: "The Rod-Bearer", gender: "Male", attitude: "indifferent" });
  const out = await check("The Rod-Bearer", 1);
  assert.equal(out.success, false);
  assert.equal(npc("The Rod-Bearer").attitude, "indifferent", JSON.stringify(out));
});

await test("a check won over an enemy moves them one step, and no further", async () => {
  await world.invoke("set_npc", { name: "Corporal Dunn", gender: "Male", attitude: "hostile" });
  const out = await check("Corporal Dunn", 20);
  assert.equal(out.success, true, JSON.stringify(out));
  assert.equal(npc("Corporal Dunn").attitude, "indifferent");
});

world.close();
await finish();
