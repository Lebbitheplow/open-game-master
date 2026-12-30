// The storyteller running a prepared fight by name, through the same
// dispatch its turn loop uses (#154). The roster, the plan and the cue are
// read back from the engine's own rows: the enemies that were made, the
// override that renamed one and set its hit points, the DM note that holds
// what the fight is worth.

import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-prepared-encounter-run");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
const { getEncounterTemplate, insertEncounterTemplate, setTemplateCued } = await import(
  "../src/lib/db/encounter-templates.ts"
);
const { listDmPrepNotes } = await import("../src/lib/db/notes.ts");
const { preparedFightsBlock } = await import("../src/lib/dm/prepared-encounter-tool.ts");
const { endEncounter } = await import("../src/lib/db/encounters.ts");

const world = await openWorld({ gameSettings: { dmMode: "ai" } });
world.addHero({ class: "fighter", level: 3, name: "Sword" });
world.addHero({ class: "cleric", level: 3, name: "Shield" });
const template = insertEncounterTemplate({
  campaignId: world.campaignId,
  name: "Goblins at the ford",
  enemies: [{ monster: "goblin", count: 2 }],
  battlefield: "a shallow ford between reeds",
  map: { mapId: null, scene: "river", seed: null, theme: null, ambient: null, width: null, height: null },
  notes: "They want the toll, not a fight.",
  extras: { rewards: "12 sp and a fishing net", phases: ["When one falls, the other flees."], overrides: [{ slot: 0, name: "Snik", hp: 3 }] },
  createdByUserId: world.owner.id,
});
setTemplateCued(template.id, true);

const run = (args) => {
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication("run_prepared_encounter", JSON.stringify(args), {
    campaign: world.campaign(),
    turn: createDmTurn(world.campaignId, [], "ai"),
    sheets,
    sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])),
    realDiceUserIds: new Set(),
  });
};

await test("the cued fight heads the storyteller's list", async () => {
  assert.match(preparedFightsBlock(world.campaign()), /\[CUED by the party lead[^\n]*Goblins at the ford: goblin x2/);
});

const result = await run({ name: "Goblins at the ford" });

await test("running it by name starts that roster, not one the model invents", async () => {
  assert.equal(result.error, undefined, JSON.stringify(result));
  assert.equal(result.prepared, "Goblins at the ford");
  const enemies = world.enemies();
  assert.equal(enemies.length, 2);
  assert.ok(enemies.every((enemy) => /goblin/i.test(enemy.slug)));
});

await test("the board is drawn as the fight's own kind of ground, not the place's", async () => {
  assert.equal(getBattleMapForEncounter(world.encounter().id)?.theme, "riverside");
});

await test("the plan lands on the fight: the override, and what it is worth", async () => {
  const snik = world.enemies().find((enemy) => enemy.displayName === "Snik");
  assert.ok(snik, `names: ${world.enemies().map((enemy) => enemy.displayName)}`);
  assert.equal(snik.maxHp, 3);
  assert.deepEqual(result.plan, ["Worth: 12 sp and a fishing net", "Phase 1: When one falls, the other flees."]);
  assert.ok(listDmPrepNotes(world.campaignId).some((note) => /Worth: 12 sp/.test(note.body)));
});

await test("running it takes the cue down, and a second fight is refused while this one is on", async () => {
  assert.equal(getEncounterTemplate(template.id).cued, false);
  assert.doesNotMatch(preparedFightsBlock(world.campaign()), /Prepared fights \(secret/, "the list should wait while a fight is on");
  const again = await run({ name: "Goblins at the ford" });
  assert.match(again.error, /already active/);
});

// Issue 1500, step 2: the notes an author wrote for a fight ("Tactics, what
// they want, when they run") go with it. Before, the storyteller saw their
// first line, cut to 120 characters, in the list of fights not yet run, and
// nothing at all once the fight had begun.
await test("while the fight is on, the storyteller's game state holds its notes", async () => {
  const block = preparedFightsBlock(world.campaign());
  assert.match(block, /^The table's prep for this fight \(secret: play the enemies by it, and never read it out\): They want the toll, not a fight\.$/);
  assert.equal(result.notes, block, "the call that began it carries them too: that turn's game state was built before the fight");
});

// The fight row's "summary" is another thing: the line start_encounter takes
// for the fight's title card (fight-opening.ts gives a prepared fight's). The
// whole note is kept apart from it, with no field on the fight to ride out on.
await test("the whole note is kept off the fight a client is sent", async () => {
  const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
  assert.equal("preparedNote" in world.encounter(), false);
  const view = activePublicEncounter(world.campaignId);
  assert.ok(view, "the fight has a view");
  assert.doesNotMatch(JSON.stringify(view), /toll|prep for this fight/);
});

await test("the notes end with the fight, and a fight nobody prepared has none", async () => {
  endEncounter(world.encounter().id, "test");
  assert.doesNotMatch(preparedFightsBlock(world.campaign()), /The table's prep for this fight/);
  await world.beginFight([{ monster: "goblin", count: 1 }]);
  assert.equal(preparedFightsBlock(world.campaign()), "");
});

await test("a note longer than the form allows, as a bundle may bring, is cut to its length; one edited since leaves the fight its own", async () => {
  endEncounter(world.encounter().id, "test");
  const { updateEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const long = `Hold the bridge.\n${"The archers keep to the far bank and never cross. ".repeat(40)}`;
  const made = insertEncounterTemplate({
    campaignId: world.campaignId,
    name: "The long bridge",
    enemies: [{ monster: "goblin", count: 2 }],
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: long,
    extras: {},
    createdByUserId: world.owner.id,
  });
  const out = await run({ name: "The long bridge" });
  assert.equal(out.error, undefined, JSON.stringify(out));
  const block = preparedFightsBlock(world.campaign());
  assert.match(block, /: Hold the bridge\. The archers keep to the far bank/);
  assert.ok(block.endsWith("..."), block.slice(-40));
  assert.ok(block.length <= 600 + 3 + 100, `${block.length} characters`);
  updateEncounterTemplate(made.id, { ...getEncounterTemplate(made.id), notes: "Changed after it began." });
  assert.equal(preparedFightsBlock(world.campaign()), block);
});

// Issue 743: a prepared fight the story opens with the party barricaded in
// takes building as start_encounter does. Its indoor scene gives way to open
// ground for the yard; a fight with its own saved board keeps that board and
// the storyteller is told no building was drawn.
const prepare = (name, map) =>
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name,
    enemies: [{ monster: "goblin", count: 2 }],
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null, ...map },
    notes: name,
    extras: {},
    createdByUserId: world.owner.id,
  });

await test("a prepared fight takes building: the party stands inside, the enemies out in the yard", async () => {
  endEncounter(world.encounter().id, "test");
  prepare("Mob at the inn", { scene: "tavern" });
  const out = await run({ name: "Mob at the inn", building: { enemySide: "east", openings: 3 } });
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.match(String(out.building), /inside a building with the enemies outside to the east/);
  const board = getBattleMapForEncounter(world.encounter().id);
  assert.notEqual(board.theme, "interior", "the yard is drawn as more inn");
  assert.ok(board.terrain.includes("+"), "the house has its door");
});

await test("a prepared fight with its own saved board keeps it, and says no building was drawn", async () => {
  endEncounter(world.encounter().id, "test");
  prepare("Ambush on the hill", { seed: 77 });
  const out = await run({ name: "Ambush on the hill", building: { enemySide: "north" } });
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.match(String(out.building), /No building was drawn/);
});

// The captain written as a foe may join the party before the fight is run.
// start_encounter refuses a list that names him beside his own sheet (#1740)
// and asks for it again without him; run by its name, the fight had no such
// list to send, so the lead's cue and the whole plan were lost.
await test("a prepared fight that names somebody who has joined the party since runs without them, its plan on the right creatures", async () => {
  const joinedWorld = await openWorld({ gameSettings: { dmMode: "ai", companions: "full" } });
  joinedWorld.addHero({ class: "fighter", level: 5, name: "Sword" });
  joinedWorld.addHero({ class: "cleric", level: 5, name: "Shield" });
  const added = await joinedWorld.invoke("add_companion", { name: "Corwin Hale", class: "fighter", gender: "Male", personality: "Earnest.", kind: "guest" });
  assert.ok(added.ok, added.error);
  const prepare = (name, enemies, overrides = []) => {
    const made = insertEncounterTemplate({
      campaignId: joinedWorld.campaignId,
      name,
      enemies,
      battlefield: "a road",
      map: { mapId: null, scene: "river", seed: null, theme: null, ambient: null, width: null, height: null },
      notes: "",
      extras: { overrides },
      createdByUserId: joinedWorld.owner.id,
    });
    setTemplateCued(made.id, true);
    return made;
  };
  const runHere = (name) => {
    const sheets = listSheets(joinedWorld.campaignId);
    return dispatchAdjudication("run_prepared_encounter", JSON.stringify({ name }), {
      campaign: joinedWorld.campaign(),
      turn: createDmTurn(joinedWorld.campaignId, [], "ai"),
      sheets,
      sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])),
      realDiceUserIds: new Set(),
    });
  };
  const alone = prepare("The captain alone", [{ monster: "bandit captain as Corwin Hale", count: 1 }]);
  const refused = await runHere("The captain alone");
  assert.match(refused.error, /Corwin Hale travels with the party/);
  assert.equal(getEncounterTemplate(alone.id).cued, false);

  const gang = prepare(
    "The captain's gang",
    [{ monster: "bandit captain as Corwin Hale", count: 1 }, { monster: "wolf", count: 2 }],
    [{ slot: 0, name: "The Captain", hp: 50 }, { slot: 1, name: "Biter", hp: 3 }],
  );
  const begun = await runHere("The captain's gang");
  assert.equal(begun.error, undefined, JSON.stringify(begun));
  assert.match(begun.leftOut, /without bandit captain as Corwin Hale/);
  const foes = joinedWorld.enemies();
  assert.deepEqual(foes.map((enemy) => enemy.slug), ["wolf", "wolf"]);
  const biter = foes.find((enemy) => enemy.displayName === "Biter");
  assert.equal(biter?.maxHp, 3);
  assert.ok(!foes.some((enemy) => enemy.displayName === "The Captain"));
  assert.equal(getEncounterTemplate(gang.id).cued, false);
});

finish();
