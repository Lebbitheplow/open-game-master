// Exercise the two ways an enemy can enter a fight, plus the GM's lookup.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";

const world = await openWorld({ gameSettings: { genre: "high_fantasy", ambienceEnabled: true } });
const { handleAddEnemies, arrivalSounds } = await import("../src/lib/dm/encounter-spawn.ts");
const { applyEncounterCall } = await import("../src/lib/dm/encounter-tools.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { ambienceTools, handlePlaySting } = await import("../src/lib/dm/ambience-tools.ts");
const { quickStatblock } = await import("../src/lib/dm/assist.ts");

try {
  world.addHero({ class: "fighter", level: 5 });
  const campaign = world.campaign();
  const sheets = world.sheets();
  const turn = createDmTurn(world.campaignId, [], "ai");
  const started = applyEncounterCall(
    campaign, turn, "start_encounter", JSON.stringify({ monster: "wolf", count: 2 }),
    sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])), { realDiceUserIds: new Set(), toolCallId: null },
  ).result;
  assert.equal(started.error, undefined);
  const wolf = { appearance: "wolf_howl", threat: "beast_growl", movement: "paws_running" };
  assert.deepEqual(started.optionalStings, [{ name: "Wolf", ...wolf }]);
  assert.deepEqual(quickStatblock(campaign, { ref: "wolf" }).sounds, wolf);
  assert.deepEqual(quickStatblock(campaign, { ref: "lizardfolk" }).sounds, { threat: "serpent_hiss", movement: "shallow_wading" });
  assert.deepEqual(quickStatblock(campaign, { ref: "guard" }).sounds, { movement: "armor_steps" });
  assert.deepEqual(arrivalSounds(campaign, [{ slug: "guard", displayName: "Clockwork courier" }]), {});
  const added = handleAddEnemies(campaign, JSON.stringify({ enemies: [
    { monster: "skeleton" }, { monster: "wolf", name: "Clockwork courier" }, { monster: "guard", hidden: true },
  ] }), sheets);
  assert.equal(added.error, undefined);
  assert.ok(world.enemies().some((enemy) => enemy.slug === "guard" && enemy.conditions.includes("hidden")));
  assert.deepEqual(added.optionalStings, [{ name: "Skeleton", movement: "bones_rattle" }]);

  // A suggested cue is no part of the tool's own list, which every call pays
  // for, so the list says where else one comes from and the tool plays it.
  const sting = ambienceTools.find((tool) => tool.function.name === "play_sting").function.parameters.properties.cue;
  assert.equal(sting.enum, undefined, "an enum would keep a strict backend from sending a suggested cue");
  assert.match(sting.description, /optionalStings/);
  assert.match(sting.description, /\bthunder\b/);
  assert.doesNotMatch(sting.description, /paws_running/);
  assert.equal(handlePlaySting(campaign, JSON.stringify({ cue: "paws_running" })).ok, true);
  assert.equal(handlePlaySting(campaign, JSON.stringify({ cue: "dungeon" })).retry, true);

  const quiet = { ...campaign, gameSettings: { ...campaign.gameSettings, ambienceEnabled: false } };
  assert.deepEqual(arrivalSounds(quiet, world.enemies()), {});
  assert.equal(quickStatblock(quiet, { ref: "wolf" }).sounds, undefined);
  console.log("test-monster-sounds: passed");
} finally {
  world.close();
}
