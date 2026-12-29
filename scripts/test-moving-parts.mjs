// Moving parts of a map (src/lib/battlemap/moving-parts.ts): floors that flip
// over a pit or crumble a round later, levers, plates, platforms, rooms that
// turn, water that rises, a chest that was a mimic, a rug over the way down.
// Pure rules first, then on a table: walks, pushes, levers, searches, rounds,
// the GM's hand, the AI GM's tools, and what each viewer's board gives away.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { FIGHTER, closeTables } from "./lib/enforce-spell-kit.mjs";
import { onTurnOf } from "./lib/enforce-spells.mjs";
import { HALL, ROOM, boardOf, charAt, fight, grid, maps, on, partNow, partRoute, post, preset, scene, spotOf, studioRoute, tokenOf, walk } from "./lib/moving-parts-world.mjs";

const { test, finish } = suite("test-moving-parts");

const { TERRAIN, tileIndex } = await import("../src/lib/battlemap/types.ts");
const parts = await import("../src/lib/battlemap/moving-parts.ts");
const { canGoOff } = await import("../src/lib/battlemap/part-state.ts");
const plan = await import("../src/lib/battlemap/moving-parts-plan.ts");
const presets = await import("../src/lib/battlemap/moving-parts-presets.ts");
const { viewParts } = await import("../src/lib/battlemap/view-parts.ts");
const { describeParts } = await import("../src/lib/battlemap/parts-describe.ts");
const { describeDrop } = await import("../src/lib/battlemap/serialize.ts");
const { shiftPlay } = await import("../src/lib/battlemap/shift-play.ts");
const editing = await import("../src/lib/battlemap/part-edit-logic.ts");
const { laid, plankTile, spans } = await import("../src/lib/battlemap/plank-lay.ts");
const { pitShapes } = await import("../src/app/campaigns/[campaignId]/pitLook.ts");
const { movingPartsSchema } = await import("../src/lib/schemas/map-paint.ts");

const rowsOf = (terrain, width) => terrain.match(new RegExp(`.{${width}}`, "g"));
const someone = (id, x, y, extra = {}) => ({ id, x, y, footprint: 1, falls: true, kind: "pc", ...extra });
const ok = (outcome) => {
  assert.ok(!("error" in outcome) && !("nothing" in outcome), JSON.stringify(outcome));
  return outcome;
};

// ---- the parts themselves ----

await test("Every preset makes a whole part, with a name and a line that says what it does.", () => {
  for (const name of presets.PART_PRESETS) {
    const set = name === "way" ? { does: { kind: "map", mapId: "m1", name: "Cellar" } } : {};
    const part = preset(name, { tiles: [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }], set });
    assert.ok(part, name);
    assert.ok(presets.PRESET_LABELS[name] && presets.PRESET_HINTS[name], name);
    assert.ok(parts.afterChoices(part.does, part.on.kind).includes(part.after), `${name}: ${part.after}`);
    assert.ok(movingPartsSchema.safeParse([part]).success, `${name} does not pass the route`);
  }
  assert.equal(preset("way", { tiles: [{ x: 2, y: 2 }] }), null, "a way needs the map it leads to");
});

await test("A list from the wire is cleaned: the map's edge stays rock, unknown words fall back, a state sent with a part is dropped.", () => {
  const [part, ...rest] = parts.normalizeMovingParts(
    [
      { id: "a", name: " Trap ", tiles: [{ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 99, y: 2 }], pads: [{ x: 0, y: 2 }], does: { kind: "ground", to: "lava", each: true }, on: { kind: "use", check: { skill: "cooking", dc: 99 } }, after: "held", state: { on: true, fired: 3 } },
      { id: "b", tiles: [], does: { kind: "ground", to: "pit" } },
      { id: "c", tiles: [{ x: 1, y: 1 }], does: { kind: "move", dx: 0, dy: 0 } },
    ],
    8,
    8,
  );
  assert.equal(rest.length, 0);
  assert.deepEqual(part.tiles, [{ x: 2, y: 2 }]);
  assert.deepEqual(part.pads, [{ x: 0, y: 2 }], "a lever may hang on the outer wall");
  assert.deepEqual(part.does, { kind: "ground", to: "pit", each: false });
  assert.deepEqual(part.on.check, { skill: "athletics", dc: 30, fails: false });
  assert.equal(part.after, "once");
  assert.deepEqual(part.state, parts.FRESH_STATE);
});

await test("Two parts sent with one id each keep their own.", () => {
  const two = parts.normalizeMovingParts([1, 2].map((x) => ({ id: "same", tiles: [{ x, y: 1 }], does: { kind: "turn" } })), 8, 8);
  assert.equal(new Set(two.map((part) => part.id)).size, 2);
});

await test("A part that went off once is spent; one that toggles or returns is not.", () => {
  const fired = (after) => ({ ...preset("lever", { tiles: [{ x: 2, y: 2 }] }), after, state: { ...parts.FRESH_STATE, on: false, fired: 1 } });
  assert.equal(canGoOff(fired("once")), false);
  assert.equal(canGoOff(fired("toggles")), true);
  assert.equal(canGoOff(fired("returns")), true);
  assert.equal(canGoOff({ ...fired("toggles"), state: { ...parts.FRESH_STATE, off: true } }), false);
});

// ---- what it does to the board ----

await test("A floor that flips drops whoever stood on it into the pit, and whoever leapt stands beside it.", () => {
  const g = grid(ROOM);
  const part = preset("flipping", { tiles: [{ x: 3, y: 3 }, { x: 4, y: 3 }] });
  const out = ok(plan.planPart(part, g, [someone("falls", 3, 3), someone("leaps", 4, 3, { leaps: true }), someone("away", 1, 1)]));
  assert.equal(out.terrain[tileIndex(8, 3, 3)], TERRAIN.pit);
  assert.deepEqual(out.pitfall, ["falls"]);
  assert.deepEqual(out.moves.map((move) => move.id), ["leaps"]);
  assert.notEqual(out.terrain[tileIndex(8, out.moves[0].x, out.moves[0].y)], TERRAIN.pit);
  const back = plan.planBack({ ...part, state: { ...part.state, on: true, squares: out.squares } }, { ...g, drawn: out.terrain, ground: out.terrain }, [someone("falls", 3, 3)]);
  assert.ok("error" in back, "the floor closed over someone in the pit");
  const shut = ok(plan.planBack({ ...part, state: { ...part.state, on: true, squares: out.squares } }, { ...g, drawn: out.terrain, ground: out.terrain }, []));
  assert.equal(shut.terrain, g.drawn);
});

await test("A square the GM painted since keeps the GM's paint when the part goes back.", () => {
  const g = grid(ROOM);
  const part = preset("lever", { tiles: [{ x: 2, y: 2 }, { x: 3, y: 2 }], set: { does: { kind: "ground", to: "water", each: false } } });
  const out = ok(plan.planPart(part, g, []));
  const painted = `${out.terrain.slice(0, tileIndex(8, 2, 2))}#${out.terrain.slice(tileIndex(8, 2, 2) + 1)}`;
  const back = ok(plan.planBack({ ...part, state: { ...part.state, squares: out.squares } }, { ...g, drawn: painted, ground: painted }, []));
  assert.equal(back.terrain[tileIndex(8, 2, 2)], "#");
  assert.equal(back.terrain[tileIndex(8, 3, 2)], ".");
});

await test("Water rises a square further each time and stops at walls and shut doors.", () => {
  const g = grid(["#######", "#..#..#", "#..+..#", "#######"]);
  const part = preset("water", { tiles: [{ x: 1, y: 1 }] }, g);
  const first = ok(plan.planPart(part, { ...g, doors: { "3,2": "locked" }, ground: g.drawn.replace("+", "#") }, []));
  assert.equal(first.terrain.split("~").length - 1, 1);
  let state = { ...part.state, fired: 1, squares: first.squares };
  let terrain = first.terrain;
  for (let round = 0; round < 5; round += 1) {
    const next = plan.planPart({ ...part, state }, { ...g, drawn: terrain, ground: terrain.replace("+", "#"), doors: { "3,2": "locked" } }, []);
    if ("nothing" in next) break;
    terrain = ok(next).terrain;
    state = { ...state, fired: state.fired + 1, squares: next.squares };
  }
  assert.deepEqual(rowsOf(terrain, 7), ["#######", "#~~#..#", "#~~+..#", "#######"]);
});

await test("Walls close in one ring a time and shoulder everyone inward.", () => {
  const g = grid(ROOM);
  const tiles = Array.from({ length: 36 }, (_, i) => ({ x: 1 + (i % 6), y: 1 + Math.floor(i / 6) }));
  const part = preset("walls", { tiles });
  const out = ok(plan.planPart(part, g, [someone("hero", 1, 1)]));
  assert.deepEqual(rowsOf(out.terrain, 8)[1], "########");
  assert.deepEqual(rowsOf(out.terrain, 8)[2], "##....##");
  const [move] = out.moves;
  assert.equal(out.terrain[tileIndex(8, move.x, move.y)], ".");
});

await test("A platform carries its riders and leaves the drop behind it; one that would leave the map does not start.", () => {
  const g = grid(["########", "#..____#", "#..____#", "########"]);
  const tiles = [{ x: 1, y: 1 }, { x: 2, y: 1 }];
  const part = preset("platform", { tiles }, g);
  const out = ok(plan.planPart(part, g, [someone("rider", 2, 1), someone("other", 2, 2)]));
  assert.deepEqual(rowsOf(out.terrain, 8)[1], "#__...".padEnd(3, "_").slice(0, 3) + "_" + ".." + "_" + "#");
  assert.deepEqual(out.moves, [{ id: "rider", x: 5, y: 1 }]);
  assert.ok("error" in plan.planPart({ ...part, does: { ...part.does, dx: 9 } }, g, []));
});

await test("A room makes a quarter turn with its doors, its people and a Large creature, and four turns bring it home.", () => {
  const g = { ...grid(["######", "#+...#", "#....#", "#....#", "#..~.#", "######"]), doors: { "1,1": "locked" } };
  const tiles = Array.from({ length: 16 }, (_, i) => ({ x: 1 + (i % 4), y: 1 + Math.floor(i / 4) }));
  const part = preset("turning", { tiles }, g);
  const out = ok(plan.planPart(part, g, [someone("hero", 2, 1), someone("ogre", 1, 3, { footprint: 2 })]));
  assert.equal(out.terrain[tileIndex(6, 4, 1)], "+");
  assert.deepEqual(out.doors, { "4,1": "locked" });
  assert.deepEqual(out.moves.find((move) => move.id === "hero"), { id: "hero", x: 4, y: 2 });
  assert.deepEqual(out.moves.find((move) => move.id === "ogre"), { id: "ogre", x: 1, y: 1 });
  let at = { x: 2, y: 1 };
  for (let i = 0; i < 4; i += 1) at = plan.quarterTurn(plan.turningBlock(part), at, 1);
  assert.deepEqual(at, { x: 2, y: 1 });
});

await test("A crate covers a plate; the lever or plate drawn on the pad does not, nor someone flying.", () => {
  const pads = [{ x: 1, y: 1 }, { x: 3, y: 1 }];
  const on = (x, extra) => ({ x, y: 1, footprint: 1, kind: "prop", ...extra });
  assert.equal(plan.padsCovered(pads, true, [on(1), on(3)]), true);
  assert.equal(plan.padsCovered(pads, true, [on(1), on(3, { stamp: "pressure-plate" })]), false);
  assert.equal(plan.padsCovered(pads, true, [on(1), on(3, { kind: "pc", flying: true })]), false);
  assert.equal(plan.padsCovered(pads, false, [on(1)]), true);
});

await test("A board saved to the library is the map as drawn, whatever has gone off on it.", () => {
  const g = grid(ROOM);
  const part = preset("trapdoor", { tiles: [{ x: 3, y: 3 }] });
  const out = ok(plan.planPart(part, g, []));
  const saved = plan.asDrawn([{ ...part, state: { ...part.state, on: true, fired: 1, turn: 1, squares: out.squares } }], { ...g, drawn: out.terrain, ground: out.terrain }, []);
  assert.equal(saved.terrain, g.drawn);
  assert.deepEqual(saved.parts[0].state, parts.FRESH_STATE);
});

// ---- what the players are shown ----

await test("The players' board carries nothing of a hidden part, a lever in sight by name, and never the name of what waits in a chest.", () => {
  const g = grid(ROOM);
  const all = new Set(Array.from({ length: 64 }, (_, i) => i));
  const hidden = preset("trapdoor", { tiles: [{ x: 3, y: 3 }] });
  const lever = { ...preset("lever", { tiles: [{ x: 5, y: 5 }], pads: [{ x: 1, y: 1 }] }), id: "l", name: "Rusty lever" };
  const mimic = { ...preset("mimic", { tiles: [{ x: 6, y: 6 }] }), id: "m", name: "Mimic chest" };
  const view = viewParts({ parts: [hidden, lever, mimic], board: g, explored: all, mine: { x: 2, y: 2 } });
  assert.deepEqual(view.parts.map((part) => [part.id, part.name, part.reach]), [["l", "Rusty lever", true]]);
  assert.ok(!JSON.stringify(view).includes("Mimic"));
  const seenMimic = { ...mimic, state: { ...mimic.state, found: true } };
  assert.deepEqual(viewParts({ parts: [seenMimic], board: g, explored: all, mine: null }).parts.map((part) => [part.name, part.mark]), [["Mimic chest", "ground"]]);
  assert.equal(viewParts({ parts: [hidden, lever], board: g, explored: new Set(), mine: null }), null, "a lever nobody has seen, and that anything here can move");
});

await test("The AI GM reads one line a part, told which the players do not know, and nothing on a board without any.", () => {
  assert.deepEqual(describeParts([]), []);
  const lines = describeParts([preset("trapdoor", { tiles: [{ x: 3, y: 3 }] }), preset("lever", { tiles: [{ x: 5, y: 5 }], pads: [{ x: 1, y: 1 }] })]);
  assert.match(lines[1], /trapdoor at \(3,3\): becomes a pit, when a character steps on it \[HIDDEN/);
  assert.match(lines[2], /when worked by hand at \(1,1\)$/);
  assert.match(describeDrop({ width: 3, terrain: ".&." }).join(" "), /& pit: 10 ft deep/);
});

await test("The board plays only what changed on the viewer's own ground: outward from the middle, a hole opening always, painting and finding never.", () => {
  const before = { terrain: "..........", n: 3 };
  const went = shiftPlay(before, { terrain: ".&&&......", width: 5, shift: { n: 4, style: "crumble", ride: null } });
  assert.equal(went.style, "crumble");
  assert.deepEqual(went.cells.map((cell) => [cell.index, cell.was, cell.now, cell.shuts]), [[1, ".", "&", false], [2, ".", "&", false], [3, ".", "&", false]]);
  assert.ok(went.cells[0].delay > went.cells[1].delay && went.cells[1].delay === 0);
  const shut = shiftPlay({ terrain: ".&........", n: 4 }, { terrain: "..........", width: 5, shift: { n: 5, style: "flip", ride: null } });
  assert.deepEqual(shut.cells.map((cell) => [cell.was, cell.now, cell.shuts]), [["&", ".", true]]);
  // A trap somebody set opens a pit with no part behind it; it still opens.
  assert.equal(shiftPlay(before, { terrain: "....&.....", width: 5, shift: null }).style, "flip");
  // The GM's brush, a square just explored and a step without a change.
  assert.equal(shiftPlay(before, { terrain: "....#.....", width: 5, shift: { n: 3, style: "rise", ride: null } }), null);
  assert.equal(shiftPlay({ terrain: "     .....", n: 3 }, { terrain: "#####.....", width: 5, shift: { n: 4, style: "rise", ride: null } }), null);
  assert.equal(shiftPlay(before, { terrain: before.terrain, width: 5, shift: { n: 4, style: "rise", ride: null } }), null);
});

await test("A platform's trip and a room's turn say where the squares came from, and only the squares the viewer has explored.", () => {
  const g = grid(ROOM);
  const all = new Set(Array.from({ length: 64 }, (_, i) => i));
  const at = (x, y) => tileIndex(8, x, y);
  const ride = (part, explored = all) => viewParts({ parts: [part], board: g, explored, mine: null }).shift.ride;
  const platform = preset("platform", { tiles: [{ x: 1, y: 1 }, { x: 2, y: 1 }] });
  const out = { ...platform, state: { ...platform.state, on: true, fired: 1, turn: 1 } };
  assert.deepEqual(ride(out), { from: [at(1, 1), at(2, 1)], dx: 3, dy: 0, turn: 0 });
  assert.deepEqual(ride({ ...out, state: { ...out.state, on: false, fired: 2, turn: 2 } }), { from: [at(4, 1), at(5, 1)], dx: -3, dy: 0, turn: 0 });
  assert.deepEqual(ride(out, new Set([at(1, 1)])).from, [at(1, 1)]);
  const room = preset("turning", { tiles: [{ x: 2, y: 2 }, { x: 3, y: 3 }] });
  assert.deepEqual(ride({ ...room, state: { ...room.state, on: true, fired: 1, turn: 1 } }), { from: [at(2, 2), at(3, 2), at(2, 3), at(3, 3)], dx: 0, dy: 0, turn: 1 });
});

await test("A drawbridge that came down is told as a deck, while it is down and only where it was seen.", () => {
  const g = grid(Array.from({ length: 8 }, () => "........"));
  const at = (x) => tileIndex(8, x, 3);
  const lever = preset("lever", { tiles: [{ x: 3, y: 3 }, { x: 4, y: 3 }, { x: 5, y: 3 }], pads: [{ x: 1, y: 1 }] });
  const down = { ...lever.state, on: true, fired: 1, turn: 1, squares: [[at(3), "~", "."], [at(4), "~", "."], [at(5), "#", "."]] };
  const bridge = (over = {}) => ({ ...lever, does: { kind: "ground", to: "floor", each: false }, style: "slide", state: down, ...over });
  const decks = (part, explored = new Set(Array.from({ length: 64 }, (_, k) => k))) => viewParts({ parts: [part], board: g, explored, mine: null })?.decks;
  assert.deepEqual(decks(bridge()), [at(3), at(4)], "a gate that slid out of a wall is no deck");
  assert.deepEqual(decks(bridge(), new Set([at(4)])), [at(4)]);
  assert.deepEqual(decks(bridge({ state: { ...down, on: false } })), []);
  assert.deepEqual(decks(bridge({ style: "fade" })), [], "ground an illusion hid is no bridge");
});

await test("A bridge's boards lie across the way it is walked, and two bridges are two.", () => {
  const rows = ["...~~...", "........", "...~~...", "...~~...", "...~~..."];
  const [one] = spans([11, 12], rows.join(""), 8);
  assert.deepEqual([one.x, one.y, one.width, one.height, one.across], [3, 1, 2, 1, true]);
  const south = ["....", "~~.~", "~~.~", "...."];
  assert.equal(spans([6, 10], south.join(""), 4)[0].across, false);
  assert.equal(spans([11, 12, 27, 28], rows.join(""), 8).length, 2);
  // Coming down, it runs out as one piece from the bank it is walked off.
  assert.deepEqual([...laid([11, 12], rows.join(""), 8)], [[11, { across: true, dx: -2, dy: 0 }], [12, { across: true, dx: -2, dy: 0 }]]);
  for (const genre of [null, "high_fantasy", "cyberpunk", "steampunk", "post_apocalyptic", "horror"]) {
    assert.ok(fs.existsSync(path.join(import.meta.dirname, "..", "public", plankTile(genre))), `${genre}: its planks are not in the set`);
  }
});

await test("Pit squares side by side are one hole: walls only round the rim, and rungs to climb out by.", () => {
  const walls = (near) => pitShapes(1, 1, near).filter((shape) => shape.kind === "fade").map((shape) => shape.fade).sort();
  assert.deepEqual(walls(() => TERRAIN.floor), ["east", "foot", "north", "south", "west"]);
  assert.deepEqual(walls(() => TERRAIN.pit), []);
  // Unexplored beside it gives no rim away.
  assert.deepEqual(walls((dx) => (dx < 0 ? " " : TERRAIN.pit)), []);
  const lines = (near) => pitShapes(1, 1, near).filter((shape) => shape.kind === "line").length;
  assert.ok(lines(() => TERRAIN.floor) > lines((dx) => (dx < 0 ? TERRAIN.pit : TERRAIN.floor)));
});

await test("The editor's tool: a drag makes a part inside the border, a lever asks for its square, and a drag over picked squares takes them away.", () => {
  const drag = editing.dragSquares({ x: 0, y: 0 }, { x: 2, y: 1 }, 8, 8, false);
  assert.deepEqual(drag, [{ x: 1, y: 1 }, { x: 2, y: 1 }]);
  assert.equal(editing.dragSquares({ x: 0, y: 0 }, { x: 0, y: 0 }, 8, 8, true).length, 1, "a lever may be set in the border");
  const made = editing.addPart([], { preset: "lever", name: "Gate", id: "a", tiles: drag }, 8, 8);
  assert.equal(editing.wantsPads(made.part), true);
  assert.equal(editing.wantsPads({ ...made.part, pads: [{ x: 5, y: 5 }] }), false);
  assert.equal(editing.wantsPads(editing.addPart([], { preset: "trapdoor", name: "Trapdoor", id: "b", tiles: drag }, 8, 8).part), false);
  assert.equal(editing.wantsPads(editing.addPart([], { preset: "plates", name: "Plates", id: "c", tiles: drag }, 8, 8).part), true);
  assert.equal(editing.addPart(made.parts, { preset: "lever", name: "Gate", id: "d", tiles: drag }, 8, 8).part.name, "Gate 2");
  assert.deepEqual(editing.addPart([], { preset: "way", name: "Way", id: "e", tiles: drag }, 8, 8), { error: "answer" });
  assert.deepEqual(editing.addPart([], { preset: "trapdoor", name: "T", id: "f", tiles: [] }, 8, 8), { error: "squares" });
  assert.deepEqual(editing.addPart(Array(parts.PART_LIMITS.parts).fill(made.part), { preset: "trapdoor", name: "T", id: "g", tiles: drag }, 8, 8), { error: "full" });
  assert.deepEqual(editing.pickSquares(drag, [{ x: 2, y: 1 }], 8), [{ x: 1, y: 1 }]);
  assert.equal(editing.pickSquares(drag, [{ x: 2, y: 1 }, { x: 3, y: 1 }], 8).length, 3);
  assert.equal(editing.partAt(made.parts, { x: 2, y: 1 }).id, "a");
  assert.equal(editing.partAt(made.parts, { x: 6, y: 6 }), null);
});

// ---- on a table ----

const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { getActiveBoard, getActiveEncounter, listEnemies, saveEncounter } = await import("../src/lib/db/encounters.ts");
const { getPreparedMap, copyPreparedMaps, listPreparedMaps } = await import("../src/lib/db/prepared-maps.ts");
const { captureBoardIntoLibrary } = await import("../src/lib/dm/map-library.ts");
const { zonesAfterMove } = await import("../src/lib/dm/zone-triggers.ts");
const { fireFightEvents } = await import("../src/lib/dm/fight-events.ts");
const { compactTurnTools, dmTurnTools, profileSignals } = await import("../src/lib/dm/turn-tools.ts");
const { sceneSecretsLine } = await import("../src/lib/dm/board-secrets.ts");

await test("A character who steps on a hidden trapdoor falls ten feet, prone, and stays down there; the players' board never hinted at it.", async () => {
  const { world, hero } = await fight([on("trapdoor", { tiles: [{ x: 4, y: 2 }] })]);
  const before = buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId);
  assert.ok(!JSON.stringify(before.moving ?? {}).includes("trapdoor") && before.movingParts === undefined);
  world.dice(6);
  const walked = await walk(world, hero, { x: 6, y: 2 });
  world.clearDice();
  assert.equal(walked.status, 200, JSON.stringify(walked.body));
  assert.deepEqual(spotOf(world, hero.id), { x: 4, y: 2 }, "the walk went on over the hole");
  assert.equal(charAt(world, 4, 2), TERRAIN.pit);
  const after = world.sheet(hero.id);
  assert.equal(after.maxHp - after.currentHp, 6);
  assert.ok(after.conditions.some((entry) => /prone/i.test(entry)));
  const view = buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId);
  assert.equal(view.moving.shift.style, "flip");
});

await test("Passive Perception that meets the DC stops the walk short of it, and the trapdoor is on the board from then on.", async () => {
  const { world, hero } = await fight([on("trapdoor", { tiles: [{ x: 4, y: 2 }], set: { spot: 5 } })]);
  await walk(world, hero, { x: 6, y: 2 });
  assert.deepEqual(spotOf(world, hero.id), { x: 3, y: 2 });
  assert.equal(charAt(world, 4, 2), ".");
  assert.equal(partNow(world, "trapdoor").state.found, true);
  // Known, it is stepped over by a walk that only passes.
  const past = await walk(world, hero, { x: 6, y: 2 });
  assert.equal(past.status, 200, JSON.stringify(past.body));
  assert.deepEqual(spotOf(world, hero.id), { x: 6, y: 2 });
  assert.equal(charAt(world, 4, 2), ".");
});

await test("A trapdoor meant for the party ignores an enemy; a shove onto one drops the creature shoved.", async () => {
  const { world, foe } = await fight([on("trapdoor", { tiles: [{ x: 5, y: 2 }] }), on("flipping", { tiles: [{ x: 7, y: 2 }], set: { leap: null } })], { foe: { x: 4, y: 2 } });
  const map = boardOf(world);
  maps.placeToken(tokenOf(world, foe.id).id, 5, 2);
  zonesAfterMove(world.campaign(), map.encounterId, { kind: "enemy", refId: foe.id }, { x: 4, y: 2 }, [{ x: 5, y: 2 }]);
  assert.equal(charAt(world, 5, 2), ".");
  maps.placeToken(tokenOf(world, foe.id).id, 7, 2);
  zonesAfterMove(world.campaign(), map.encounterId, { kind: "enemy", refId: foe.id }, { x: 6, y: 2 }, [{ x: 7, y: 2 }], { forced: true });
  assert.equal(charAt(world, 7, 2), TERRAIN.pit);
  assert.ok(world.enemies()[0].conditions.some((entry) => /prone/i.test(entry)));
});

await test("A save to leap clear: made, the character stands beside the hole unhurt.", async () => {
  const { world, hero } = await fight([on("flipping", { tiles: [{ x: 4, y: 2 }], set: { spot: null } })]);
  world.dice(20);
  await walk(world, hero, { x: 4, y: 2 });
  world.clearDice();
  assert.equal(charAt(world, 4, 2), TERRAIN.pit);
  assert.notDeepEqual(spotOf(world, hero.id), { x: 4, y: 2 });
  assert.equal(world.sheet(hero.id).currentHp, world.sheet(hero.id).maxHp);
});

await test("A crumbling floor cracks underfoot, holds this round, and is gone the next.", async () => {
  const { world, hero } = await fight([on("crumbling", { tiles: [{ x: 3, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }], set: { spot: null } })]);
  await walk(world, hero, { x: 6, y: 2 });
  assert.deepEqual(spotOf(world, hero.id), { x: 6, y: 2 });
  const view = buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId);
  assert.equal(view.moving.cracks.length, 3);
  saveEncounter({ ...world.encounter(), round: world.encounter().round + 1 });
  await fireFightEvents(world.campaign());
  assert.deepEqual([3, 4, 5].map((x) => charAt(world, x, 2)), ["_", "_", "_"]);
});

await test("A floor that flips swings shut a round later, but not over someone still down there.", async () => {
  const { world, hero } = await fight([on("flipping", { tiles: [{ x: 4, y: 2 }], set: { spot: null, leap: null } })]);
  await walk(world, hero, { x: 4, y: 2 });
  const round = world.encounter().round;
  saveEncounter({ ...world.encounter(), round: round + 1 });
  await fireFightEvents(world.campaign());
  assert.equal(charAt(world, 4, 2), TERRAIN.pit, "it shut over them");
  maps.placeToken(tokenOf(world, hero.id).id, 2, 2);
  saveEncounter({ ...world.encounter(), round: round + 2 });
  await fireFightEvents(world.campaign());
  assert.equal(charAt(world, 4, 2), ".");
});

await test("Rising water spreads by itself, once a round.", async () => {
  const { world } = await fight([on("water", { tiles: [{ x: 5, y: 2 }] })]);
  const wet = () => boardOf(world).drawnTerrain.split("~").length - 1;
  for (const [round, expected] of [[1, 0], [2, 1], [2, 1], [3, 5]]) {
    saveEncounter({ ...world.encounter(), round });
    await fireFightEvents(world.campaign());
    assert.equal(wet(), expected, `round ${round}`);
  }
});

await test("A lever is worked beside it, once a turn with the free interaction, and opens and shuts what it is joined to.", async () => {
  const gate = { ...on("lever", { tiles: [{ x: 7, y: 2 }], pads: [{ x: 1, y: 0 }] }), id: "gate", name: "Rusty lever" };
  const rows = HALL.map((row, y) => (y > 0 && y < 5 ? `${row.slice(0, 7)}#${row.slice(8)}` : row));
  const { world, hero } = await fight([gate], { hero: { x: 5, y: 3 } }, rows);
  const user = world.sheet(hero.id).userId;
  const pull = () => onTurnOf(world, hero.id, () => post(world, user, partRoute, "battle-map/part", { partId: "gate" }));
  assert.equal((await pull()).status, 409, "from across the hall");
  maps.placeToken(tokenOf(world, hero.id).id, 2, 1);
  const pulled = await pull();
  assert.equal(pulled.status, 200, JSON.stringify(pulled.body));
  assert.equal(charAt(world, 7, 2), ".");
  assert.ok(pulled.body.view.moving.parts.some((part) => part.name === "Rusty lever" && part.reach && part.on));
  assert.equal((await pull()).status, 200);
  assert.equal(charAt(world, 7, 2), "#");
  assert.equal((await post(world, user, partRoute, "battle-map/part", {})).status, 400);
});

await test("A lever behind a check stays put on a failure, or goes off on one when it was set to.", async () => {
  const lock = (id, fails, x) => ({ ...on("lever", { tiles: [{ x, y: 4 }], pads: [{ x: 1, y: 0 }] }), id, name: id, does: { kind: "ground", to: "water", each: false }, on: { kind: "use", check: { skill: "athletics", dc: 25, fails } } });
  const { world, hero } = await fight([lock("wheel", false, 5), lock("lock", true, 8)], { hero: { x: 2, y: 1 } });
  const user = world.sheet(hero.id).userId;
  for (const partId of ["wheel", "lock"]) {
    world.dice(1);
    const tried = await onTurnOf(world, hero.id, () => post(world, user, partRoute, "battle-map/part", { partId }));
    world.clearDice();
    assert.equal(tried.status, 200, JSON.stringify(tried.body));
  }
  assert.equal(charAt(world, 5, 4), ".");
  assert.equal(charAt(world, 8, 4), "~");
});

await test("Plates open the way when each has weight on it, and a door held by one shuts when it is stepped off.", async () => {
  const plates = { ...on("plates", { tiles: [{ x: 7, y: 2 }], pads: [{ x: 3, y: 2 }, { x: 3, y: 4 }] }), id: "plates", does: { kind: "ground", to: "water", each: false } };
  const held = { ...on("plates", { tiles: [{ x: 9, y: 1 }], pads: [{ x: 3, y: 2 }] }), id: "held", does: { kind: "ground", to: "difficult", each: false }, on: { kind: "step", who: "any", all: false }, after: "held" };
  const { world, hero } = await fight([plates, held]);
  await walk(world, hero, { x: 3, y: 2 });
  assert.equal(charAt(world, 7, 2), ".", "one plate of two");
  assert.equal(charAt(world, 9, 1), ",");
  maps.placeTokens(boardOf(world).id, world.campaignId, [{ kind: "prop", refId: "crate", name: "Crate", spot: { x: 3, y: 4 } }]);
  await walk(world, hero, { x: 4, y: 2 });
  assert.equal(charAt(world, 9, 1), ".", "stepped off");
  await walk(world, hero, { x: 3, y: 2 });
  assert.equal(charAt(world, 7, 2), "~", "a crate on the other plate");
});

await test("A platform carries its rider over the drop and back, a trip a round.", async () => {
  const rows = ["############", "#..______..#", "#..______..#", "#..________#", "#..________#", "############"];
  const ride = { ...on("platform", { tiles: [{ x: 1, y: 1 }, { x: 2, y: 1 }] }), id: "ride", on: { kind: "round", round: 2, every: 1 } };
  const { world, hero } = await fight([ride], { hero: { x: 2, y: 1 }, foe: { x: 10, y: 2 } }, rows);
  const spots = [];
  for (const round of [2, 3]) {
    saveEncounter({ ...world.encounter(), round });
    await fireFightEvents(world.campaign());
    spots.push(spotOf(world, hero.id));
  }
  assert.deepEqual(spots, [{ x: 5, y: 1 }, { x: 2, y: 1 }]);
  assert.equal(boardOf(world).drawnTerrain, rows.join(""));
});

await test("A trap from the rules springs from the board by its own numbers.", async () => {
  const { world, hero } = await fight([on("trap", { tiles: [{ x: 4, y: 2 }], set: { does: { kind: "trap", trap: "Spiked Pit" }, spot: null } })]);
  await walk(world, hero, { x: 4, y: 2 });
  assert.ok(world.sheet(hero.id).currentHp < world.sheet(hero.id).maxHp);
  assert.equal(partNow(world, "trap").state.fired, 1);
});

await test("A chest that was a mimic joins the fight where it stood; on a scene its fight begins on that board, everyone where they were.", async () => {
  const chest = { x: 4, y: 2, name: "Chest", kind: "prop", stamp: "chest" };
  const mimic = on("mimic", { tiles: [{ x: 4, y: 2 }], pads: [{ x: 4, y: 2 }], on: { kind: "use", check: null }, shown: true });
  const { world, hero } = await scene([mimic], { props: [chest, { x: 9, y: 4, name: "Barrel", kind: "prop" }] });
  maps.placeToken(tokenOf(world, hero.id).id, 3, 2);
  const touched = await post(world, world.sheet(hero.id).userId, partRoute, "battle-map/part", { partId: "mimic" });
  assert.equal(touched.status, 200, JSON.stringify(touched.body));
  const begun = getActiveEncounter(world.campaignId);
  assert.ok(begun, "no fight began");
  const [foe] = listEnemies(begun.id);
  assert.match(foe.displayName, /mimic/i);
  assert.deepEqual(spotOf(world, hero.id), { x: 3, y: 2 });
  assert.deepEqual(spotOf(world, foe.id), { x: 4, y: 2 });
  const names = maps.listTokens(boardOf(world).id).map((token) => token.name);
  assert.ok(names.includes("Barrel") && !names.includes("Chest"), names.join());
});

await test("On a scene every walk is a round: a crack gives way on the next one.", async () => {
  const { world, hero } = await scene([on("crumbling", { tiles: [{ x: 4, y: 2 }], set: { spot: null } })]);
  const walked = await walk(world, hero, { x: 5, y: 2 });
  assert.equal(walked.status, 200, JSON.stringify(walked.body));
  assert.equal(charAt(world, 4, 2), ".");
  await walk(world, hero, { x: 6, y: 2 });
  assert.equal(charAt(world, 4, 2), "_");
});

await test("A search finds what it meets the DC of, and a wall that was never there is gone.", async () => {
  const rows = HALL.map((row, y) => (y > 0 && y < 5 ? `${row.slice(0, 5)}#${row.slice(6)}` : row));
  const wall = on("illusionWall", { tiles: [{ x: 5, y: 2 }] });
  const { world, hero } = await scene([wall], { rows });
  const { findParts } = await import("../src/lib/dm/moving-parts.ts");
  assert.deepEqual(findParts(world.campaign(), [hero.id], 14), []);
  assert.equal(charAt(world, 5, 2), "#");
  assert.ok(findParts(world.campaign(), [hero.id], 15).length);
  assert.equal(charAt(world, 5, 2), ".");
});

await test("A rug over a trapdoor takes the party to another map of the library, by its name when its id is another library's.", async () => {
  const { world, hero } = await scene(() => [on("way", { tiles: [{ x: 3, y: 2 }], set: { shown: true, does: { kind: "map", mapId: "elsewhere", name: "The cellar" } } })], { others: ["The cellar"] });
  const before = boardOf(world).id;
  const gone = await post(world, world.sheet(hero.id).userId, partRoute, "battle-map/part", { partId: "way" });
  assert.equal(gone.status, 200, JSON.stringify(gone.body));
  assert.notEqual(boardOf(world).id, before);
  assert.ok(tokenOf(world, hero.id), "the party is not on it");
});

await test("A smashed door is open.", async () => {
  const rows = HALL.map((row, y) => (y > 0 && y < 5 ? `${row.slice(0, 5)}${y === 2 ? "+" : "#"}${row.slice(6)}` : row));
  const { world, hero } = await fight([], { hero: { x: 4, y: 2 } }, rows);
  maps.setBattleMapScene(boardOf(world).id, { doors: { "5,2": "locked" } });
  const { boardAfterBreaking } = await import("../src/lib/dm/moving-parts-worked.ts");
  assert.deepEqual(boardAfterBreaking(world.campaign(), "a clay jug", hero.id, null), []);
  assert.equal(boardAfterBreaking(world.campaign(), "the oak door", hero.id, null).length, 1);
  assert.equal(boardOf(world).terrain[tileIndex(12, 5, 2)], "+");
});

await test("The GM works any part, puts it back and switches it off; a player may not reach that door.", async () => {
  const { world } = await scene([on("custom", { tiles: [{ x: 6, y: 3 }] })], { gameSettings: { dmMode: "human" } });
  const studio = (userId, body) => post(world, userId, studioRoute, "dm/map-studio", body);
  const deed = (what) => studio(world.owner.id, { do: "part", partId: "custom", deed: what });
  const player = world.addHero(FIGHTER).userId;
  assert.equal((await studio(player, { do: "part", partId: "custom", deed: "go" })).status, 403);
  assert.equal((await deed("go")).status, 200);
  assert.equal(charAt(world, 6, 3), TERRAIN.pit);
  assert.equal((await deed("back")).status, 200);
  assert.equal(charAt(world, 6, 3), ".");
  await deed("off");
  assert.equal(partNow(world, "custom").state.off, true);
  const sent = await studio(world.owner.id, { do: "parts", movingParts: [{ ...on("ice", { tiles: [{ x: 5, y: 3 }] }), state: { on: true } }] });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  assert.deepEqual(boardOf(world).movingParts.map((part) => [part.id, part.state.on]), [["ice", false]]);
  assert.equal((await studio(world.owner.id, { do: "parts", movingParts: [{ tiles: [], does: { kind: "explode" }, on: {} }] })).status, 400);
});

await test("The parts are saved with the map: opened, captured and copied to another campaign as drawn.", async () => {
  const { world, prepared } = await scene([on("trapdoor", { tiles: [{ x: 6, y: 3 }] })], { gameSettings: { dmMode: "human" } });
  assert.equal(getPreparedMap(world.campaignId, prepared.id).movingParts.length, 1);
  await post(world, world.owner.id, studioRoute, "dm/map-studio", { do: "part", partId: "trapdoor", deed: "go" });
  const saved = captureBoardIntoLibrary(world.campaign(), "As it stands");
  assert.ok(!("error" in saved), JSON.stringify(saved));
  assert.equal(saved.map.movingParts[0].state.fired, 0);
  assert.equal(saved.map.terrain, HALL.join(""));
  const other = await openWorld();
  copyPreparedMaps(world.campaignId, other.campaignId);
  assert.ok(listPreparedMaps(other.campaignId).every((map) => map.movingParts.length === 1));
});

// ---- the AI GM ----

const names = (tools) => tools.map((tool) => tool.function.name);

await test("The AI GM is told what the scene's ground will do, and works a part by its name through the call every window has.", async () => {
  const { world } = await scene([{ ...on("lever", { tiles: [{ x: 6, y: 3 }] }), name: "Drawbridge", does: { kind: "ground", to: "water", each: false } }]);
  assert.match(sceneSecretsLine(world.campaignId), /Drawbridge at \(6,3\)/);
  const out = await world.invoke("apply_hazard", { type: "trap", trap: "the drawbridge" });
  assert.ok(out.ok, JSON.stringify(out));
  assert.equal(charAt(world, 6, 3), "~");
});

await test("shift_ground opens a pit there and then or under the next foot, puts one back, and says what is wrong with a bad call.", async () => {
  const { world, hero } = await scene([]);
  const shift = async (args) => { const out = await world.invoke("shift_ground", args); return out.ok ? out.result : out; };
  assert.equal((await shift({ to: "pit", x: 5, y: 3, x2: 6, y2: 3, name: "Rotten floor" })).ok, true);
  assert.equal(charAt(world, 6, 3), TERRAIN.pit);
  assert.equal((await shift({ part: "Rotten floor", undo: true })).ok, true);
  assert.equal(charAt(world, 6, 3), ".");
  assert.equal((await shift({ to: "pit", x: 4, y: 2, hidden: true, name: "Loose flags" })).ok, true);
  assert.equal(charAt(world, 4, 2), ".");
  maps.setBattleMapMovingParts(boardOf(world).id, boardOf(world).movingParts.map((part) => ({ ...part, spot: null, leap: null })));
  await walk(world, hero, { x: 4, y: 2 });
  assert.equal(charAt(world, 4, 2), TERRAIN.pit);
  assert.equal((await shift({ to: "pit" })).retry, true);
  assert.equal((await shift({ part: "Portcullis" })).retry, true);
  const count = boardOf(world).movingParts.length;
  assert.equal((await shift({ to: "pit", x: 0, y: 0 })).retry, true, "the border");
  assert.equal(boardOf(world).movingParts.length, count);
});

await test("The tool is offered while a board is up, to small and large windows; the trimmed set keeps its room.", async () => {
  const { world } = await scene([on("trapdoor", { tiles: [{ x: 6, y: 3 }] })]);
  const campaign = world.campaign();
  assert.ok(names(compactTurnTools(campaign, false, false, profileSignals(campaign, world.sheets(), false), []).tools).includes("shift_ground"));
  assert.ok(names(dmTurnTools(campaign, false, false, false)).includes("shift_ground"));
  assert.ok(!names(dmTurnTools(campaign, false, false, true)).includes("shift_ground"));
  const bare = await openWorld();
  assert.ok(!names(dmTurnTools(bare.campaign(), false, false, false)).includes("shift_ground"));
  // The one list a wide window gets for both sides of a fight does not change as a map comes up.
  assert.ok(names(dmTurnTools(bare.campaign(), false, false, false, true)).includes("shift_ground"));
});

await test("A pit trap the GM set on a square leaves its pit on the board; a Locking Pit shuts again.", async () => {
  for (const [trap, left] of [["Simple Pit", TERRAIN.pit], ["Locking Pit", "."]]) {
    const { world, hero } = await scene([]);
    const set = await world.invoke("apply_hazard", { type: "trap", trap, place: true, fromX: 4, fromY: 2 });
    assert.ok(set.ok, JSON.stringify(set));
    const { liveZones, saveZones } = await import("../src/lib/dm/zone-store.ts");
    const map = boardOf(world);
    // Nobody notices it in passing.
    saveZones(map.id, liveZones(map, getActiveBoard(world.campaignId)).map((zone) => ({ ...zone, hidden: false })));
    world.dice(6);
    await walk(world, hero, { x: 6, y: 2 });
    world.clearDice();
    assert.equal(charAt(world, 4, 2), left, trap);
    assert.equal(world.sheet(hero.id).maxHp - world.sheet(hero.id).currentHp, 6, `${trap} fell once`);
  }
});

await finish();
await closeTables();
