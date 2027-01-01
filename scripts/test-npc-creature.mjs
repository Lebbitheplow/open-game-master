// A friend who is no person fights as the creature they are (issue 1785,
// src/lib/dm/npc-creature.ts): a manticore that joined the party struck with
// a shortsword and a dagger, because a tracked NPC with no stat block took
// the soldier's block the party's level calls for, and because a companion's
// sheet made a human of it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-npc-creature");
const { creatureSaidOf } = await import("../src/lib/dm/npc-kind-logic.ts");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const { handleSetNpc } = await import("../src/lib/dm/social-tools.ts");
const { handleAddCompanion } = await import("../src/lib/dm/companion-tools.ts");
const { applyEncounterCall } = await import("../src/lib/dm/encounter-tools.ts");
const { npcCreature } = await import("../src/lib/dm/npc-creature.ts");
const { getNpcByName, setNpcAttitude, upsertNpc } = await import("../src/lib/db/npcs.ts");
const encounters = await import("../src/lib/db/encounters.ts");

const world = await openWorld({ gameSettings: { ttsEnabled: false, companionMode: "full" } });
world.addHero({ name: "Brakk", race: "half-orc", class: "barbarian" });
const state = (args) => handleNpcState(world.campaign(), JSON.stringify(args));
const setNpc = (args) => handleSetNpc(world.campaign(), JSON.stringify(args));
const rowOf = (fight, name) => encounters.listEnemies(fight.id).find((row) => row.displayName === name);
const strikes = (row) => row.stats.attacks.map((attack) => attack.name).join(", ");

await test("the record's own words say who is a creature, and a person who only goes by one is a person", () => {
  const known = [
    { name: "Manticore", type: "monstrosity" },
    { name: "Griffon", type: "monstrosity" },
    { name: "Young Red Dragon", type: "dragon" },
    { name: "Wolf", type: "beast" },
    { name: "Dire Wolf", type: "beast" },
    { name: "Goat", type: "beast" },
    { name: "Ghost", type: "undead" },
  ];
  const said = (npc) => creatureSaidOf({ name: "Vex", ...npc }, known)?.name ?? null;
  for (const npc of [
    { role: "manticore" },
    { role: "tamed manticore companion" },
    { trait: "A proud, battle-scarred manticore who trusts only Brakk" },
    { trait: "The party's manticore; hungry" },
    { name: "Manticore" },
    { name: "Bristle the Manticore" },
    { name: "Bristle", aliases: ["the manticore"] },
  ]) {
    assert.equal(said(npc), "Manticore", JSON.stringify(npc));
  }
  assert.equal(said({ role: "young red dragon" }), "Young Red Dragon");
  assert.equal(said({ trait: "a tame dire wolf" }), "Dire Wolf", "the longest name");
  assert.equal(said({ name: "Wolf", trait: "loyal pet" }), "Wolf");
  for (const npc of [
    { role: "griffon rider" },
    { trait: "Once killed a young red dragon" },
    { trait: "Keeps a pet wolf" },
    { trait: "A hunter of the manticore" },
    { trait: "a stubborn old goat" },
    { name: "Halvar the Wolf", trait: "a sellsword" },
    { name: "Ghost", trait: "quiet thief" },
    { name: "Captain Mara", role: "captain" },
  ]) {
    assert.equal(said(npc), null, JSON.stringify(npc));
  }
});

await test("a manticore that joined the party bites, claws and throws its spikes, whatever the party's level", async () => {
  const told = setNpc({ name: "Vex", attitude: "friendly", gender: "Female", race: "manticore", trait: "Proud and always hungry" });
  assert.match(told.note, /Manticore.*own stat block/);
  assert.doesNotMatch(told.note, /not a race/);
  assert.match(state({ name: "Vex", withParty: true }).note, /they are the Manticore/);
  // The record had only its name and a note.
  upsertNpc({ campaignId: world.campaignId, name: "Bristle", trait: "A tamed griffon, wary of strangers" });
  state({ name: "Bristle", withParty: true, disarmed: true });
  upsertNpc({ campaignId: world.campaignId, name: "Mara", trait: "A captain of the watch" });
  assert.match(state({ name: "Mara", withParty: true }).note, /if they are a creature/);
  const fight = await world.beginFight([{ monster: "wolf" }]);
  const vex = rowOf(fight, "Vex");
  assert.equal(vex.stats.type.split(" ")[0].toLowerCase(), "monstrosity");
  assert.match(strikes(vex), /Bite/);
  assert.match(strikes(vex), /Claw/);
  assert.match(strikes(vex), /Tail Spike/);
  assert.doesNotMatch(strikes(vex), /sword|dagger|spear|club/i);
  assert.match(strikes(rowOf(fight, "Bristle")), /Beak|Talons|Claws/);
  assert.match(strikes(rowOf(fight, "Mara")), /spear|sword/i, "a person still fights as a person under arms");
  const aside = encounters.getActiveEncounter(world.campaignId).legendary.aside ?? [];
  assert.ok(!aside.includes(rowOf(fight, "Bristle").id), "nobody takes a griffon's claws from it");
  const over = encounters.getActiveEncounter(world.campaignId);
  over.status = "ended";
  encounters.saveEncounter(over);
});

await test("what a creature is counts in talk too, and one the story has against the party is fielded as itself", async () => {
  const campaign = world.campaign();
  assert.equal(npcCreature(campaign, getNpcByName(world.campaignId, "Vex")), "monstrosity");
  assert.equal(npcCreature(campaign, getNpcByName(world.campaignId, "Bristle")), "monstrosity");
  assert.equal(npcCreature(campaign, { statBlock: "", race: "hill_dwarf", name: "Basilisk", trait: "", role: "", aliases: [] }), "hill_dwarf", "a people on the record settles it");
  const { resolveEnemyRequests } = await import("../src/lib/dm/encounter-spawn.ts");
  const foe = upsertNpc({ campaignId: world.campaignId, name: "Old Scathe", trait: "A cruel manticore" });
  setNpcAttitude(foe.id, "hostile", "");
  const out = resolveEnemyRequests(campaign.gameSettings, [{ monster: "Old Scathe" }], [], world.campaignId);
  assert.equal(out.resolved[0].npcId, foe.id);
  assert.match(out.resolved[0].stats.attacks.map((attack) => attack.name).join(), /Tail Spike/);
});

await test("an ally nothing on record tells the kind of is said so as the fight opens, and set_npc makes them it there and then", async () => {
  upsertNpc({ campaignId: world.campaignId, name: "Skarn" });
  state({ name: "Skarn", withParty: true });
  const opened = applyEncounterCall(
    world.campaign(),
    { id: "turn" },
    "start_encounter",
    JSON.stringify({ enemies: [{ monster: "wolf" }], absent: [] }),
    world.sheets(),
    new Map(world.sheets().map((sheet) => [sheet.id, sheet])),
    { realDiceUserIds: new Set(), toolCallId: null },
  ).result;
  assert.equal(opened.ok, true, opened.error);
  assert.match(opened.alliesNote, /Nothing on record says what Mara and Skarn are.*set_npc with race/);
  const fight = encounters.getActiveEncounter(world.campaignId);
  const before = rowOf(fight, "Skarn");
  assert.match(strikes(before), /sword|spear|dagger/i);
  encounters.patchEnemyHp(before.id, before.maxHp - 3, "alive");
  assert.match(setNpc({ name: "Skarn", race: "manticore" }).note, /Skarn is the Manticore in this fight too/);
  const after = rowOf(fight, "Skarn");
  assert.equal(after.id, before.id);
  assert.match(strikes(after), /Tail Spike/);
  assert.equal(after.slug, "manticore");
  assert.equal(after.ac, after.stats.ac);
  assert.equal(after.currentHp, after.maxHp - 3, "the wounds they have");
  assert.doesNotMatch(setNpc({ name: "Skarn", race: "manticore" }).note, /in this fight too/, "once");
  assert.doesNotMatch(setNpc({ name: "Mara", trait: "A captain of the watch" }).note, /in this fight/);
  assert.match(strikes(rowOf(fight, "Mara")), /spear|sword/i);
});

await test("a creature gets no companion's sheet, and the refusal says how it comes along", () => {
  const sheets = world.sheets();
  const add = (args) => handleAddCompanion(world.campaign(), JSON.stringify({ class: "fighter", gender: "Female", personality: "Proud.", kind: "party", ...args }), sheets);
  for (const args of [{ name: "Skarn", race: "manticore" }, { name: "Manticore" }, { name: "Skarn", personality: "A tamed manticore, always hungry" }]) {
    const refused = add(args);
    assert.match(refused.error ?? "", /set_npc .*npc_state .*"withParty":true/, JSON.stringify(refused));
    assert.equal(refused.retry, true);
  }
  assert.equal(add({ name: "Ilse", race: "human", personality: "Once rode a griffon" }).ok, true);
});

finish();
