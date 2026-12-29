// Whose move it is comes from the server (src/lib/dm/turn-call-logic.ts,
// turn-call.ts): a narration stored while a fight runs keeps its own turn
// call only when it names the combatant the pointer rests on. The narrator of
// a four-hero campaign closed reply after reply on "**Grusha, it's your
// move.**" while the board had Tobin's turn, and on "**Whose move is it?**"
// (2026-12-26). Out of a fight nothing is read.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-turn-call");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: false } });
const { turnCallHolder } = await import("../src/lib/dm/turn-call.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");

const bryn = world.addHero({ name: "Bryn", class: "fighter", level: 1, abilities: { str: 16 }, proficiencies: TRAINED });
const model = await fakeModel();
model.pointAt(world);

const tell = async (text) => {
  model.script([reply({ text })]);
  model.claims([]);
  return (await model.turn(world, "I keep my guard up and watch them.", bryn.id, bryn.userId))?.content ?? "";
};

await test("The pointer rests on the hero whose player takes the turn: that hero is the one a turn call may name.", async () => {
  await world.beginFight([{ monster: "goblin" }], { heroFaces: { [bryn.id]: 18 } });
  assert.equal(turnCallHolder(getCampaignById(world.campaignId), { resolvedCharacterIds: [] }), "Bryn");
  assert.equal(turnCallHolder(getCampaignById(world.campaignId), { resolvedCharacterIds: [bryn.id] }), null, "a turn this DM turn ended is about to pass on");
});

await test("A narration that hands the move to a foe on the hero's turn is stored without that line.", async () => {
  const read = await tell("The goblin circles, blade low, looking for a gap in Bryn's guard.\n\n**The goblin's turn is next.** Steel scrapes on the cobbles.");
  assert.ok(!/turn is next/.test(read), `the table read: ${read}`);
  assert.ok(read.includes("The goblin circles") && read.includes("Steel scrapes"), `the table read: ${read}`);
});

await test("A question to the table about whose move it is never reaches it.", async () => {
  const read = await tell("The goblin spits and squares up to her, and the yard goes quiet around the two of them.\n\n**Whose move is it?**");
  assert.ok(!/Whose move/.test(read), `the table read: ${read}`);
  assert.ok(read.includes("squares up"), `the table read: ${read}`);
});

await test("A line that names the hero the pointer rests on stays as the narrator wrote it.", async () => {
  const read = await tell("The goblin feints left and thinks better of it.\n\nIt is Bryn's turn still. What does she do?");
  assert.ok(read.includes("It is Bryn's turn still."), `the table read: ${read}`);
});

await test("Out of a fight the same words are the story's own.", async () => {
  await world.invoke("end_encounter", { outcome: "truce" });
  assert.equal(turnCallHolder(getCampaignById(world.campaignId), { resolvedCharacterIds: [] }), null);
  const read = await tell("The old sergeant taps the chessboard between them and grins through his beard.\n\n\"Whose move is it?\" he asks, though he knows. Whose move is it, indeed.");
  assert.ok(read.includes("Whose move is it, indeed."), `the table read: ${read}`);
});

model.close();
world.close();
await finish();
