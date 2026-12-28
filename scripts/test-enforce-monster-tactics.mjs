// How a creature made in the Workshop fights, read by the storyteller
// (issue 1500, step 2's "a capped Tactics field on homebrew monsters can
// follow, read the same way"; src/lib/dm/tactics-logic.ts). The text goes
// with the creature's block into any fight it is in, prepared or not: the
// storyteller reads it in the game state while a creature that says it is
// standing, and in the result of the call that began the fight. A prepared
// fight's own notes are the nearer prep and are read instead. No player is
// sent it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-monster-tactics");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { endEncounter, listEnemies, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { preparedFightsBlock } = await import("../src/lib/dm/prepared-encounter-tool.ts");
const { createHomebrewMonster, getHomebrewMonster, updateHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");

const world = await openWorld({ gameSettings: { dmMode: "ai" } });
for (const [name, heroClass] of [["Sword", "fighter"], ["Shield", "cleric"], ["Bow", "ranger"], ["Staff", "wizard"]]) {
  world.addHero({ class: heroClass, level: 5, name });
}

const HOUND = "Goes for the smallest of them and will not leave a kill.";
const KEEPER = "Stays by the altar and sends the hounds first.";
const brew = (name, cr, tactics) => {
  const base = draftFromCr(name, cr);
  return createHomebrewMonster(world.owner.id, tactics ? { ...base, stats: { ...base.stats, tactics } } : base, "");
};
const hound = brew("Ash Hound", 0.5, HOUND);
brew("Cinder Keeper", 1, KEEPER);
brew("Plain Brute", 0.5, "");

const context = () => {
  const sheets = listSheets(world.campaignId);
  return {
    campaign: world.campaign(),
    turn: createDmTurn(world.campaignId, [], "ai"),
    sheets,
    sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])),
    realDiceUserIds: new Set(),
  };
};
// By the storyteller's own tools, as its turn loop calls them.
const start = (enemies) => dispatchAdjudication("start_encounter", JSON.stringify({ enemies, summary: "They come out of the smoke." }), context());
const state = () => preparedFightsBlock(world.campaign());
const close = () => {
  const encounter = world.encounter();
  if (encounter) {
    endEncounter(encounter.id, "test");
  }
};
const HEAD = "How these creatures fight, from the table's prep (secret: play them by it, and never read it out): ";

await test("a fight of creatures that say nothing reads as before: no line, no word in the result", async () => {
  const started = await start([{ monster: "Plain Brute", count: 2 }, { monster: "goblin", count: 2 }]);
  assert.equal(started.ok, true, JSON.stringify(started).slice(0, 300));
  assert.ok(!("tactics" in started));
  assert.equal(state(), "");
  close();
});

await test("the fight's copy of a Workshop creature carries what its author wrote", async () => {
  const started = await start([{ monster: "Ash Hound", count: 2 }]);
  assert.equal(started.ok, true, JSON.stringify(started).slice(0, 300));
  for (const enemy of listEnemies(world.encounter().id)) {
    assert.equal(enemy.stats.tactics, HOUND, enemy.displayName);
  }
  close();
});

await test("the storyteller reads it in the result of the call that began the fight, and in the game state after", async () => {
  const started = await start([{ monster: "Ash Hound", count: 2 }, { monster: "goblin", count: 1 }]);
  assert.equal(started.tactics, `${HEAD}Ash Hound: ${HOUND}`);
  assert.equal(state(), `${HEAD}Ash Hound: ${HOUND}`, "two hounds, said once");
  close();
});

await test("each kind in the fight is said once, in the order they stand", async () => {
  await start([{ monster: "Cinder Keeper", count: 1 }, { monster: "Ash Hound", count: 2 }]);
  assert.equal(state(), `${HEAD}Cinder Keeper: ${KEEPER} | Ash Hound: ${HOUND}`);
  close();
});

await test("a kind with none left standing is no longer said, and the line goes with the fight", async () => {
  await start([{ monster: "Cinder Keeper", count: 1 }, { monster: "Ash Hound", count: 2 }]);
  const [keeperRow, first, second] = listEnemies(world.encounter().id);
  patchEnemyHp(first.id, 0, "dead");
  assert.match(state(), /Ash Hound: /, "one hound still stands");
  patchEnemyHp(second.id, 0, "dead");
  assert.equal(state(), `${HEAD}Cinder Keeper: ${KEEPER}`);
  patchEnemyHp(keeperRow.id, 0, "dead");
  assert.equal(state(), "");
  close();
  assert.ok(!state().includes(HOUND), "nothing of it outside a fight");
});

await test("a later edit in the Workshop does not change a fight already begun, and the next fight has it", async () => {
  await start([{ monster: "Ash Hound", count: 1 }]);
  const stored = getHomebrewMonster(world.owner.id, hound.id);
  const changed = "Runs at the first sight of fire.";
  updateHomebrewMonster(world.owner.id, hound.id, { ...stored.draft, stats: { ...stored.draft.stats, tactics: changed } }, stored.desc);
  assert.match(state(), /will not leave a kill/, "this fight's copy is as it was fielded");
  close();
  await start([{ monster: "Ash Hound", count: 1 }]);
  assert.equal(state(), `${HEAD}Ash Hound: ${changed}`);
  close();
  updateHomebrewMonster(world.owner.id, hound.id, stored.draft, stored.desc);
});

let made = 0;
const prepare = (notes, enemies) =>
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name: `Fight ${(made += 1)}`,
    enemies,
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes,
    extras: undefined,
    createdByUserId: world.owner.id,
  });
const run = (template) => dispatchAdjudication("run_prepared_encounter", JSON.stringify({ name: template.name }), context());

await test("a prepared fight's own notes are the nearer prep: they are read, and the creatures' are not", async () => {
  const started = await run(prepare("They want the bell, not the party.", [{ monster: "Ash Hound", count: 2 }, { monster: "Cinder Keeper", count: 1 }]));
  assert.equal(started.ok, true, JSON.stringify(started).slice(0, 300));
  assert.match(started.notes, /They want the bell/);
  assert.ok(!("tactics" in started));
  assert.match(state(), /They want the bell/);
  assert.ok(!state().includes(HOUND) && !state().includes(KEEPER));
  close();
});

await test("a prepared fight with no notes reads what its creatures say", async () => {
  const started = await run(prepare("", [{ monster: "Ash Hound", count: 2 }]));
  assert.equal(started.ok, true, JSON.stringify(started).slice(0, 300));
  assert.ok(!("notes" in started));
  assert.equal(started.tactics, `${HEAD}Ash Hound: ${HOUND}`);
  assert.equal(state(), `${HEAD}Ash Hound: ${HOUND}`);
  close();
});

await test("no player is sent it: not on the board, not in the fight's list", async () => {
  // The second hero is a player's, on a seat of their own.
  const player = { id: world.sheets().find((sheet) => sheet.userId !== world.owner.id).userId };
  await start([{ monster: "Ash Hound", count: 2 }, { monster: "Cinder Keeper", count: 1 }]);
  const board = JSON.stringify(buildPlayerMapView(world.campaignId, player.id, {}));
  const list = JSON.stringify(activePublicEncounter(world.campaignId, {}));
  assert.ok(board.length > 200 && list.length > 100, "there is a view to read");
  for (const [name, sent] of [["board", board], ["list", list]]) {
    assert.ok(!sent.includes("will not leave a kill") && !sent.includes("Stays by the altar"), `the ${name} does not carry it`);
    assert.ok(!sent.includes("tactics"), `the ${name} has no such field`);
  }
  close();
});

await finish();
