// Hidden things on the map, kept from the players until the GM shows them
// (src/lib/dm/board-secrets.ts): what hide_or_reveal is pointed at, the
// console's tool on a deployed map's GM-only marker, secret door and hidden
// prop; creatures that go down hidden from start_encounter and add_enemies
// (the AI's flag and the console's "hidden" word); the hidden condition
// moving a figure off and on the players' board, an attack from hiding and
// a check_notice showing it; a notice turning up a secret door or a marker;
// the tool offered only where the window has room for it; the AI's board
// text marking who the players cannot see; the TV's board from the GM's seat
// holding none of it; and the region map's hidden pins.
import assert from "node:assert/strict";
import { register } from "node:module";
import { openWorld } from "./lib/enforce-world.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const logic = await import("../src/lib/dm/board-secrets-logic.ts");
const { parseFightRoster } = await import("../src/lib/dm/encounter-template-logic.ts");
const { normalizeProps } = await import("../src/lib/battlemap/scene.ts");
const { sceneRequestSchema } = await import("../src/lib/schemas/map-paint.ts");
const { listObjects, setDmOnly } = await import("../src/lib/battlemap/objects.ts");
const { autoGroups, TOOL_GROUPS } = await import("../src/lib/dm/tool-profiles.ts");

let failed = 0;
async function test(name, run) {
  try {
    await run();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`not ok - ${name}`);
    console.log(error);
  }
}

// ---- pure ----

// A 6 by 3 room with a door in its east wall at (5,1).
const ROOM = "......" + ".....+" + "......";
const board = (overrides = {}) => ({
  width: 6,
  height: 3,
  drawnTerrain: ROOM,
  doors: { "5,1": "secret" },
  labels: [{ x: 1, y: 1, text: "Trapdoor", dmOnly: true }],
  tokens: [
    { id: "t1", kind: "enemy", refId: "e1", name: "Lurker", hidden: true },
    { id: "t2", kind: "pc", refId: "c1", name: "Odo", hidden: false },
  ],
  ...overrides,
});

await test("a target is found as a creature by name or id, a marker by its words, a door by its square", () => {
  assert.equal(logic.findSecretTarget(board(), { target: "lurker", hidden: false }).kind, "token");
  assert.equal(logic.findSecretTarget(board(), { target: "e1", hidden: false }).token.name, "Lurker");
  assert.equal(logic.findSecretTarget(board(), { target: "trapdoor", hidden: false }).kind, "label");
  const door = logic.findSecretTarget(board(), { target: "secret door", x: 5, y: 1, hidden: false });
  assert.deepEqual(door, { kind: "door", x: 5, y: 1 });
});

await test("new words with a square are a new marker; without one the retry names what is hidden", () => {
  const placed = logic.findSecretTarget(board(), { target: "Buried chest", x: 2, y: 2, hidden: true });
  assert.deepEqual(placed, { kind: "newLabel", label: { x: 2, y: 2, text: "Buried chest", dmOnly: true } });
  const lost = logic.findSecretTarget(board(), { target: "Buried chest", hidden: true });
  assert.match(lost.error, /Nothing on the board is called "Buried chest"/);
  assert.match(lost.error, /hidden creatures: Lurker/);
  assert.match(lost.error, /GM-only markers: "Trapdoor"/);
  assert.match(lost.error, /secret doors at \(5,1\)/);
  assert.match(logic.findSecretTarget(board(), { target: "door", hidden: false }).error, /door's square/);
  assert.match(logic.findSecretTarget(board(), { target: "door", x: 1, y: 1, hidden: false }).error, /no door at \(1,1\)/);
  assert.match(logic.findSecretTarget(board(), { target: "Chest", x: 9, y: 9, hidden: true }).error, /off the board/);
});

await test("a found secret door opens, a locked one stays locked, and hiding one makes it secret", () => {
  assert.deepEqual(logic.doorsAfter({ "5,1": "secret" }, 5, 1, false), {});
  assert.equal(logic.doorsAfter({ "5,1": "locked" }, 5, 1, false), null);
  assert.equal(logic.doorsAfter({}, 5, 1, false), null);
  assert.deepEqual(logic.doorsAfter({}, 5, 1, true), { "5,1": "secret" });
  assert.equal(logic.doorsAfter({ "5,1": "secret" }, 5, 1, true), null);
});

await test("the board keeps a secret while a creature, a marker or a door is hidden, and opens the tool's group", () => {
  assert.equal(logic.boardHoldsSecrets(board()), true);
  assert.equal(logic.boardHoldsSecrets(board({ doors: {}, labels: [], tokens: [] })), false);
  assert.equal(logic.boardHoldsSecrets(board({ doors: { "5,1": "locked" }, labels: [], tokens: [] })), false);
  assert.ok(autoGroups({ inEncounter: true, boardSecrets: true }).has("secrets"));
  assert.ok(!autoGroups({ inEncounter: true }).has("secrets"));
  assert.deepEqual([...TOOL_GROUPS.secrets.tools], ["hide_or_reveal", "shift_ground"]);
});

await test("a console line ending in hidden fields its foes unseen; a name holding the word keeps it", () => {
  assert.deepEqual(parseFightRoster("goblin x2 hidden"), [{ monster: "goblin", count: 2, hidden: true }]);
  assert.deepEqual(parseFightRoster("goblin hidden x2"), [{ monster: "goblin", count: 2, hidden: true }]);
  assert.deepEqual(parseFightRoster("goblin riding wolf hidden"), [{ monster: "goblin", count: 1, mount: "wolf", hidden: true }]);
  assert.deepEqual(parseFightRoster("Hidden One"), [{ monster: "Hidden One", count: 1 }]);
  assert.deepEqual(parseFightRoster([{ monster: "bandit", count: 1, hidden: true }]), [{ monster: "bandit", count: 1, hidden: true }]);
});

await test("a notice turns up the secret door nearest whoever noticed, and the markers its reason names", () => {
  const doors = { "11,2": "secret", "1,1": "secret", "5,5": "locked" };
  const labels = [{ x: 9, y: 2, text: "Pressure plate", dmOnly: true }, { x: 3, y: 3, text: "Old well", dmOnly: false }, { x: 0, y: 0, text: "Ox", dmOnly: true }];
  const near = logic.noticedSecrets({ doors, labels }, { aboutDoors: true, reason: "a pressure plate under the dust", near: [{ x: 8, y: 2 }] });
  assert.deepEqual(near, { door: { x: 11, y: 2 }, labels: [0] });
  assert.equal(logic.noticedSecrets({ doors, labels }, { aboutDoors: true, reason: "", near: [{ x: 20, y: 20 }] }).door, null, "too far to find either");
  assert.equal(logic.noticedSecrets({ doors, labels }, { aboutDoors: false, reason: "", near: [{ x: 11, y: 2 }] }).door, null, "only a notice for secret doors finds one");
  assert.deepEqual(logic.noticedSecrets({ doors, labels }, { aboutDoors: false, reason: "an ox cart", near: [] }).labels, [], "a word under three letters names nothing");
  assert.ok(logic.holdsHidden(["Prone", " Hidden "]));
  assert.ok(!logic.holdsHidden(["invisible"]));
});

await test("a prepared map's prop keeps its hidden flag, and the layers list and GM-only action read it", () => {
  const props = normalizeProps([{ x: 1, y: 1, name: "Chest", kind: "prop", hidden: true }, { x: 2, y: 1, name: "Barrel", kind: "prop", hidden: "yes" }], ROOM, 6, 3);
  assert.equal(props[0].hidden, true);
  assert.equal("hidden" in props[1], false, "only a plain true hides a prop");
  const objects = { labels: [], props, lights: [], doors: {}, zones: [], drawings: [] };
  assert.equal(listObjects(objects).find((row) => row.name === "Chest").dmOnly, true);
  const shown = setDmOnly(objects, [{ kind: "props", x: 1, y: 1 }], false);
  assert.equal("hidden" in shown.props[0], false);
  const hidden = setDmOnly(shown, [{ kind: "props", x: 2, y: 1 }], true);
  assert.equal(hidden.props[1].hidden, true);
});

// ---- a table ----

const { getDatabase } = await import("../src/lib/db/core.ts");
const { createPreparedMap } = await import("../src/lib/db/prepared-maps.ts");
const { openSceneOnPreparedMap } = await import("../src/lib/dm/map-library.ts");
const { getActiveBoard, endEncounter, listEnemies } = await import("../src/lib/db/encounters.ts");
const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { sceneSecretsLine } = await import("../src/lib/dm/board-secrets.ts");
const { dmTurnTools, compactTurnTools, profileSignals } = await import("../src/lib/dm/turn-tools.ts");
const { buildEncounterState } = await import("../src/lib/dm/turn-encounter-state.ts");
const { estimateTokens } = await import("../src/lib/dm/context-budget.ts");
const { patchEnemyConditions, getEnemy } = await import("../src/lib/db/encounters.ts");
const { getOverworld, overworldView, setOverworldPins } = await import("../src/lib/db/overworld.ts");

const world = await openWorld({ gameSettings: { dmMode: "human", ttsEnabled: false } });
world.signIn?.(world.owner);
world.addHero({ name: "Odo", class: "fighter", level: 3 });
const mara = world.addHero({ name: "Mara", class: "wizard", level: 3 });
const player = mara.userId;

const names = (tools) => tools.map((tool) => tool.function.name);
const inFight = () => Boolean(getActiveBoard(world.campaignId)?.kind === "fight");
// The full and trimmed sets, and the compact set as a small window is
// offered it now.
const offered = () => ({
  full: names(dmTurnTools(world.campaign(), inFight(), false, false)),
  lean: names(dmTurnTools(world.campaign(), inFight(), false, true)),
  compact: names(compactTurnTools(world.campaign(), inFight(), false, profileSignals(world.campaign(), world.sheets(), inFight()), []).tools),
});
const hide = async (args) => {
  const out = await world.invoke("hide_or_reveal", args);
  assert.ok(out.ok, JSON.stringify(out));
  return out.result;
};
const boardMap = () => getBattleMapForEncounter(getActiveBoard(world.campaignId).id);

// A 12 by 5 hall: a door in the east wall at (11,2), the party's way in at
// the west end.
const HALL = "............" + "............" + "...........+" + "............" + "............";

const cost = (tools) => estimateTokens(JSON.stringify(tools));
let leanBefore = 0;
await test("with no board up the tool is not offered, and a call says so", async () => {
  assert.ok(!offered().compact.includes("hide_or_reveal"));
  leanBefore = cost(dmTurnTools(world.campaign(), false, false, true));
  const out = await world.invoke("hide_or_reveal", { target: "Chest" });
  assert.equal(out.ok ? out.result.retry : true, true);
});

let scene;
await test("a deployed map keeps its secret door, GM-only marker and hidden prop from the players and the TV", () => {
  const prepared = createPreparedMap({
    campaignId: world.campaignId,
    name: "The vault",
    width: 12,
    height: 5,
    terrain: HALL,
    ambient: "bright",
    theme: "dungeon",
    seed: 3,
    scene: {
      doors: { "11,2": "secret" },
      labels: [{ x: 9, y: 2, text: "Pressure plate", dmOnly: true }],
      props: [{ x: 8, y: 1, name: "Gilded chest", kind: "prop", hidden: true }, { x: 2, y: 3, name: "Barrel", kind: "prop" }],
    },
  });
  const opened = openSceneOnPreparedMap(world.campaign(), prepared.id, "The vault");
  assert.ok(!("error" in opened), JSON.stringify(opened));
  scene = getActiveBoard(world.campaignId);
  assert.equal(scene.kind, "scene");
  const chest = listTokens(boardMap().id).find((token) => token.name === "Gilded chest");
  assert.equal(chest.hidden, true, "the hidden prop goes down hidden");
  assert.equal(listTokens(boardMap().id).find((token) => token.name === "Barrel").hidden, false);

  const gm = buildPlayerMapView(world.campaignId, world.owner.id, { fullVision: true });
  assert.ok(gm.tokens.some((token) => token.name === "Gilded chest"), "the GM sees it");
  assert.ok(gm.labels.some((label) => label.text === "Pressure plate"));
  assert.ok(gm.doors);

  const tv = buildPlayerMapView(world.campaignId, world.owner.id, { fullVision: true, table: true });
  assert.ok(!tv.tokens.some((token) => token.name === "Gilded chest"), "the GM's TV keeps the hidden prop off");
  assert.ok(tv.tokens.some((token) => token.name === "Barrel"));
  assert.ok(!tv.labels.some((label) => label.text === "Pressure plate"), "nor the GM-only marker");
  assert.equal(tv.doors, undefined, "nor the door states");
  assert.equal(tv.terrain[2 * 12 + 11], "#", "the secret door is a wall on the TV");

  const seat = buildPlayerMapView(world.campaignId, player, {});
  assert.ok(!seat.tokens.some((token) => token.name === "Gilded chest"));
  assert.ok(!seat.labels.some((label) => label.text === "Pressure plate"));
});

await test("the AI GM is told what an exploring board keeps; a small window is offered the tool, a larger one keeps its room", () => {
  const line = sceneSecretsLine(world.campaignId);
  assert.match(line, /Gilded chest/);
  assert.match(line, /"Pressure plate"/);
  assert.match(line, /\(11,2\)/);
  const now = offered();
  assert.ok(now.compact.includes("hide_or_reveal"), "the secrets group opens while the board keeps something");
  assert.ok(!now.full.includes("hide_or_reveal") && !now.lean.includes("hide_or_reveal"), "the full and trimmed sets carry no new tool");
  // The trimmed set costs a board that keeps secrets nothing more than any
  // other: a 48K window keeps its room (budget:lean-48k).
  assert.equal(cost(dmTurnTools(world.campaign(), false, false, true)), leanBefore);
});

await test("a notice for secret doors turns up the one beside whoever noticed, its reason the marker, and the console's tool the prop", async () => {
  const mapNow = boardMap();
  const mara = world.sheets().find((sheet) => sheet.name === "Mara");
  const token = listTokens(mapNow.id).find((entry) => entry.refId === mara.id);
  (await import("../src/lib/db/battle-maps.ts")).placeToken(token.id, 10, 2);
  const noticed = await world.invoke("check_notice", { sense: "investigation", about: "traps_and_secret_doors", dc: 1, characterIds: [mara.id], reason: "a pressure plate before a seam in the wall" });
  assert.ok(noticed.ok, JSON.stringify(noticed));
  assert.match(JSON.stringify(noticed.result.shown ?? []), /secret door at \(11,2\) is found/);
  assert.match(JSON.stringify(noticed.result.shown ?? []), /Pressure plate/, JSON.stringify(noticed.result));
  assert.match((await hide({ target: "Gilded chest" })).note, /shown/);
  const tv = buildPlayerMapView(world.campaignId, world.owner.id, { fullVision: true, table: true });
  assert.ok(tv.tokens.some((token) => token.name === "Gilded chest"));
  assert.ok(tv.labels.some((label) => label.text === "Pressure plate"));
  assert.equal(tv.terrain[2 * 12 + 11], "+", "the found door is a door");
  assert.equal(sceneSecretsLine(world.campaignId), "", "nothing is kept now");
  assert.match((await hide({ target: "Gilded chest" })).note, /already shown/);
});

await test("a new marker goes down for the GM only, and a player's own character is never hidden", async () => {
  assert.match((await hide({ target: "Loose stone", x: 4, y: 4, hidden: true })).note, /for the GM only/);
  assert.deepEqual(boardMap().labels.find((label) => label.text === "Loose stone"), { x: 4, y: 4, text: "Loose stone", dmOnly: true });
  const refused = await world.invoke("hide_or_reveal", { target: "Odo", hidden: true });
  const result = refused.ok ? refused.result : refused;
  assert.equal(result.refused ?? (refused.ok ? undefined : "rules"), "rules", JSON.stringify(refused));
  endEncounter(scene.id, "test");
});

await test("a foe asked for hidden goes down off the players' board and order, and the AI's board names it hidden", async () => {
  await world.beginFight([{ monster: "goblin" }, { monster: "goblin", name: "Lurker", hidden: true }]);
  const lurker = world.enemies().find((enemy) => enemy.displayName === "Lurker");
  assert.ok(lurker);
  const token = listTokens(boardMap().id).find((entry) => entry.refId === lurker.id);
  assert.equal(token.hidden, true);
  const seen = activePublicEncounter(world.campaignId);
  assert.ok(!seen.order.some((entry) => entry.name === "Lurker"), "not in the players' order");
  assert.ok(!buildPlayerMapView(world.campaignId, player, {}).tokens.some((entry) => entry.refId === lurker.id));
  assert.ok(lurker.conditions.some((entry) => entry === "hidden"), "it holds the hidden condition, as a creature that took the Hide action does");
  const state = buildEncounterState(world.campaignId, world.sheets());
  assert.match(state.map, /Lurker[^\n]*off the players' board/);
});

await test("the hidden condition moves a creature off the players' board and back, whichever way it is written", async () => {
  const goblin = world.enemies().find((enemy) => enemy.displayName !== "Lurker");
  const tokenOf = (id) => listTokens(boardMap().id).find((entry) => entry.refId === id);
  const set = await world.invoke("set_condition", { enemyId: goblin.id, condition: "hidden", reason: "it slips into the brush" });
  assert.ok(set.ok, JSON.stringify(set));
  assert.equal(tokenOf(goblin.id).hidden, true, "set_condition hidden takes it off the board");
  const cleared = await world.invoke("clear_condition", { enemyId: goblin.id, condition: "hidden", reason: "it steps out" });
  assert.ok(cleared.ok, JSON.stringify(cleared));
  assert.equal(tokenOf(goblin.id).hidden, false, "clear_condition hidden puts it back");
  // The GM's own reveal ends the hiding too, or its next swing struck from it.
  patchEnemyConditions(goblin.id, [...getEnemy(goblin.id).conditions, "hidden"]);
  assert.equal(tokenOf(goblin.id).hidden, true);
  await hide({ target: goblin.displayName });
  assert.ok(!getEnemy(goblin.id).conditions.includes("hidden"));
  assert.equal(tokenOf(goblin.id).hidden, false);
});

await test("a check_notice against a hidden creature that someone passes puts it on the players' board", async () => {
  const lurker = world.enemies().find((enemy) => enemy.displayName === "Lurker");
  // Its Stealth sets the DC: a 1 on the die, which every passive beats.
  world.dice(1);
  const out = await world.invoke("check_notice", { againstEnemyId: lurker.id, reason: "a shape in the reeds" });
  world.clearDice();
  assert.ok(out.ok, JSON.stringify(out));
  assert.match(JSON.stringify(out.result.shown ?? []), /Lurker is spotted/);
  assert.equal(listTokens(boardMap().id).find((entry) => entry.refId === lurker.id).hidden, false);
  assert.ok(!getEnemy(lurker.id).conditions.includes("hidden"), "spotted, it is no longer hidden");
});

await test("add_enemies fields a hidden reinforcement, the console's hidden word too, and the tool shows it", async () => {
  const added = await world.invoke("add_enemies", { enemies: [{ monster: "goblin", name: "Sneak", hidden: true }] });
  assert.ok(added.ok, JSON.stringify(added));
  const row = added.result.added.find((entry) => entry.name === "Sneak");
  assert.match(row.hidden, /Do not name it/);
  const sneak = listEnemies(getActiveBoard(world.campaignId).id).find((enemy) => enemy.displayName === "Sneak");
  assert.equal(listTokens(boardMap().id).find((entry) => entry.refId === sneak.id).hidden, true);

  const typed = await world.invoke("add_enemies", { enemies: "wolf hidden" });
  assert.ok(typed.ok, JSON.stringify(typed));
  const wolf = listEnemies(getActiveBoard(world.campaignId).id).find((enemy) => /wolf/i.test(enemy.displayName));
  assert.equal(listTokens(boardMap().id).find((entry) => entry.refId === wolf.id).hidden, true);

  assert.ok(getEnemy(sneak.id).conditions.includes("hidden"));
  const odo = world.sheets().find((sheet) => sheet.name === "Odo");
  const fight = getActiveBoard(world.campaignId);
  fight.turnIndex = fight.order.findIndex((entry) => entry.enemyId === sneak.id);
  (await import("../src/lib/db/encounters.ts")).saveEncounter(fight);
  // Beside Odo, so its swing reaches.
  const tokens = listTokens(boardMap().id);
  const odoAt = tokens.find((entry) => entry.refId === odo.id);
  const taken = new Set(tokens.map((entry) => `${entry.x},${entry.y}`));
  const beside = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]
    .map(([dx, dy]) => ({ x: odoAt.x + dx, y: odoAt.y + dy }))
    .find((at) => !taken.has(`${at.x},${at.y}`) && boardMap().terrain[at.y * boardMap().width + at.x] === ".");
  (await import("../src/lib/db/battle-maps.ts")).placeToken(tokens.find((entry) => entry.refId === sneak.id).id, beside.x, beside.y);
  const struck = await world.invoke("enemy_attack", { enemyId: sneak.id, targetCharacterId: odo.id });
  assert.ok(struck.ok && !struck.result.error, JSON.stringify(struck));
  assert.match(struck.result.gaveAway ?? "", /attacked from hiding/);
  assert.equal(listTokens(boardMap().id).find((entry) => entry.refId === sneak.id).hidden, false, "its attack gave it away");
  assert.ok(!getEnemy(sneak.id).conditions.includes("hidden"));
  assert.ok(activePublicEncounter(world.campaignId).order.some((entry) => entry.name === "Sneak"), "in the players' order now");
  assert.match((await hide({ target: "Sneak", hidden: true })).note, /hidden: off the players' board/);
});

await test("a hidden pin on the region map is whoever runs the story's alone, and a save that leaves the flag out keeps it", () => {
  const map = getOverworld(world.campaignId);
  setOverworldPins(world.campaignId, [
    { id: "", x: 2, y: 2, label: "Old camp" },
    { id: "", x: 4, y: 4, label: "Dragon's lair", hidden: true },
  ]);
  const pins = getOverworld(world.campaignId).pins;
  assert.equal(pins.length, 2);
  assert.ok(map);
  assert.deepEqual(overworldView(world.campaignId, false).map.pins.map((pin) => pin.label), ["Old camp"]);
  assert.deepEqual(overworldView(world.campaignId, true).map.pins.map((pin) => pin.label), ["Old camp", "Dragon's lair"]);
  // An app from before hidden pins sends the list back without the field.
  setOverworldPins(world.campaignId, pins.map((pin) => {
    const sent = { ...pin };
    delete sent.hidden;
    return sent;
  }));
  assert.equal(getOverworld(world.campaignId).pins[1].hidden, true);
  setOverworldPins(world.campaignId, pins.map((pin) => ({ ...pin, hidden: false })));
  assert.equal(overworldView(world.campaignId, false).map.pins.length, 2, "shown to the players");
});

await test("a prop's Only I see it survives the map route's schema", () => {
  // The editor saves through the route (dm/maps/[mapId]), whose schema is
  // what reaches setLibraryScene: a key it does not name is dropped.
  const parsed = sceneRequestSchema.parse({ props: [{ x: 1, y: 1, name: "Chest", kind: "prop", hidden: true }, { x: 2, y: 1, name: "Barrel", kind: "prop" }] });
  assert.equal(parsed.props[0].hidden, true, "the hidden prop stays hidden");
  assert.equal(parsed.props[1].hidden, undefined);
  assert.equal(normalizeProps(parsed.props, ".".repeat(25), 5, 5)[0].hidden, true);
});

getDatabase();
if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
