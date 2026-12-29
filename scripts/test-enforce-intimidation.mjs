// Intimidation that works makes the person comply while the threat holds;
// it does not raise their attitude (arc run 2026-12-26, #43).
//
// A hero put both fists on the alderman's table: Intimidation 20 against DC
// 15, and social_check answered "attitude: friendly, attitudeShifted: up".
// A threatened person became a friend.
//   - a threat that works leaves the attitude where it was, says the person
//     complies, and marks them cowed in GAME STATE while the party is there;
//   - a decisive one costs the bully their standing with them;
//   - the mark is lifted when the party leaves, when they are won another
//     way, when a threat fails, and when the story moves their attitude;
//   - a failed check's note asks for the answer to be shown (F180).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-intimidation");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { getNpcByName } = await import("../src/lib/db/npcs.ts");
const { npcRosterForPrompt } = await import("../src/lib/dm/social-tools.ts");
const { listRelationshipsForSubject } = await import("../src/lib/db/relationships.ts");
const { parseNpcState, serializeNpcState, npcCowedBy } = await import("../src/lib/dm/npc-state-logic.ts");

const grusha = world.addHero({ name: "Grusha Ashtusk", class: "barbarian", level: 3, abilities: { str: 16, cha: 12 } });
const tobin = world.addHero({ name: "Tobin Brackenhelm", class: "cleric", level: 3, abilities: { wis: 16, cha: 12 } });
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const goTo = (name) => upsertCurrentLocation({ campaignId: world.campaignId, name });
goTo("The ferry house");
await world.invoke("set_npc", { name: "Alderman Besskara", attitude: "indifferent", gender: "Female", location: "The ferry house" });

const npc = () => getNpcByName(world.campaignId, "Alderman Besskara");
const rosterLine = () => npcRosterForPrompt(world.campaignId).find((entry) => entry.name === "Alderman Besskara")?.state ?? "";
const approvalOf = (sheet) => listRelationshipsForSubject(world.campaignId, "Alderman Besskara").find((entry) => entry.characterId === sheet.id)?.approval ?? 0;
// One social_check with the d20 fixed, on a fresh exchange.
async function sway(sheet, approach, face) {
  world.say("dm", `The alderman waits, ${face}.`);
  world.say("player", approach === "intimidate" ? "I lean over the table: tell us, or the whole wharf hears it from me." : "I ask her, plainly and kindly, to tell us.", sheet);
  world.dice([face]);
  const out = await world.invoke("social_check", { characterId: sheet.id, npc: "Alderman Besskara", approach, reason: "what the ferry house was built on" });
  world.clearDice();
  assert.equal(out.ok, true, JSON.stringify(out));
  return out.result;
}

await test("F25: a decisive Intimidation leaves the alderman indifferent: she complies, cowed, and thinks the less of the one who threatened her.", async () => {
  const before = approvalOf(grusha);
  const result = await sway(grusha, "intimidate", 19);
  assert.equal(result.success, true);
  assert.equal(result.complies, true);
  assert.equal(result.attitude, "indifferent", "a threat warmed her");
  assert.equal(result.attitudeShifted, null);
  assert.match(result.note, /^Grusha Ashtusk cows Alderman Besskara: the check beats the DC\. Alderman Besskara does what was demanded, unwilling, while the threat holds/);
  assert.match(result.note, /stays indifferent: never narrate them as won over or as a friend/);
  assert.equal(npc().attitude, "indifferent");
  assert.deepEqual(npc().state.cowed, { by: "Grusha Ashtusk", place: "The ferry house" });
  assert.ok(approvalOf(grusha) < before, `her regard for Grusha did not drop: ${before} to ${approvalOf(grusha)}`);
});

await test("GAME STATE says she is cowed while the party is there, and stops saying it once they have left.", async () => {
  assert.equal(rosterLine(), "cowed by Grusha Ashtusk: complies while the threat holds, and is no friend for it");
  goTo("Harrowmere wharf");
  assert.equal(rosterLine(), "", "the threat held after the party walked away");
  goTo("The ferry house");
  assert.match(rosterLine(), /^cowed by Grusha Ashtusk/);
});

await test("Being won over in words lifts the mark, and so does a threat that fails.", async () => {
  const won = await sway(tobin, "persuade", 19);
  assert.equal(won.success, true);
  assert.equal(npc().state.cowed, undefined, "she was persuaded and is still marked cowed");
  await sway(grusha, "intimidate", 19);
  assert.ok(npc().state.cowed);
  const called = await sway(grusha, "intimidate", 2);
  assert.equal(called.success, false);
  assert.equal(called.complies, undefined);
  assert.equal(npc().state.cowed, undefined, "a failed threat still holds her");
  assert.match(called.note, /fails to sway Alderman Besskara\. Narrate Alderman Besskara refusing, in words or in what they do, so the table sees the answer\./);
});

await test("The story moving how she feels lifts the mark too, and the mark survives its own storage.", async () => {
  await world.invoke("set_npc", { name: "Alderman Besskara", attitude: "indifferent" });
  await sway(grusha, "intimidate", 19);
  assert.ok(npc().state.cowed);
  await world.invoke("set_npc", { name: "Alderman Besskara", attitude: "friendly" });
  assert.equal(npc().state.cowed, undefined);
  const stored = serializeNpcState({ ...parseNpcState(""), cowed: { by: "Grusha Ashtusk", place: "The ferry house" } });
  assert.deepEqual(parseNpcState(stored).cowed, { by: "Grusha Ashtusk", place: "The ferry house" });
  assert.equal(serializeNpcState(parseNpcState("")), "", "an untouched NPC keeps its empty column");
  const same = (a, b) => a === b;
  assert.equal(npcCowedBy(parseNpcState(stored), "The ferry house", same), "Grusha Ashtusk");
  assert.equal(npcCowedBy(parseNpcState(stored), "Elsewhere", same), null);
  assert.equal(npcCowedBy(parseNpcState(""), "The ferry house", same), null);
});

await finish();
