// The place's own features on its battle map, and the places combatants
// declared (src/lib/battlemap/place-features-logic.ts,
// declared-positions-logic.ts). In the arc run of 2026-12-26 all five boards
// were drawn from a seed and the word "dungeon": a gallery flooded "at chest
// depth" was dry stone, an undercroft with boat bays and a stair into black
// water was a bare cave, a scriptorium of reading desks had no desk, and a
// scholar told to hide behind one opened the fight in the front line. The
// layouts below are the run's own.
import assert from "node:assert/strict";
import { register } from "node:module";
import { suite } from "./lib/enforce-harness.mjs";

register("./lib/register-alias.mjs", import.meta.url);
const { test, finish } = suite("test-place-features");
const { readPlaceFeatures, dressBoard, placedFeaturesLine } = await import("../src/lib/battlemap/place-features-logic.ts");
const { readDeclaredPositions, placeDeclared } = await import("../src/lib/battlemap/declared-positions-logic.ts");
const { generateBattleMap } = await import("../src/lib/battlemap/generate.ts");

const UNDERCROFT =
  "A square stone stairwell drops from the ferry house's north wall into a low vaulted undercroft of black brick and silt-stained flagstones. Boat bays line the west wall, their mooring rings rusted and empty; the floor is damp and ankle-deep in lake water that seeps through the brickwork. At the far end, a narrower stair descends into black water that does not reflect the torchlight — it swallows it. Iron rings are set into the ceiling beams, and scratch marks score the stone walls at the waterline.";
const GALLERY =
  "A flooded gallery of black brick and green weed at chest depth, entered by a cut in the brickwork below the scriptorium stairs. A dozen paces in stands the scriptorium door — oiled hinges, a lintel carved with a bell above a wave. The far side of the hall leads to the gate arch and the sound of the bell; the water runs still.";
const SCRIPTORIUM =
  "The reading hall above is dry; the scriptorium below it is flooded to the knee. Shelves of pulped books lean into the black water, reading desks stand in a grid with inkwells rusted to their feet, and a second stair descends toward the chapel's undercroft. Grusha's torch shows the waterline's stain on every shelf.";
const NAVE =
  "Inside the great doors the chapel is dry: a long nave of grey flagstones open to the overcast sky through the missing roof, columns furred with weed, pews half-collapsed and shrouded in dried weed. The altar stone stands at the far end beneath a shattered window arch. A band of dead sigil-marks runs along the walls, broken in one section where the mason's work simply stops.";
const BELL =
  "The bell chamber is a vaulted room of black water, standing perfectly still, with the drowned bell hung in a cradle of corroded iron above it. A stone lip runs around the water's edge where the party stands. The opened bronze door to the Chapel Antechamber is at the chamber's near end, its sigil-band still lit with cold bronze light.";
const DRY_ROOM =
  "A dry side-chamber cut into the brickwork above the waterline, reached from the flooded gallery's side passage. A scholar's cell: straw bed, cold hearth, walls covered in months of chalk mapping of the chapel's passages and the bell chamber.";
const CUT = "A narrow cut in the brickwork at the waterline opens into a low, vaulted passage of black brick and silt-stained stone. The water is ankle-deep and still, reflecting the torchlight in long, unbroken lines.";
const SIDE = "Low black-brick walls, ankle-deep water that deepens as it runs. The passage opens ahead onto a half-flooded street of the drowned quarter, where a stone gate arch rises through the water surface.";

const by = (features, label) => features.find((feature) => feature.label === label);

await test("The undercroft: boat bays on the west wall, the stair into black water at the far end, and no flood for ankle-deep damp.", () => {
  const features = readPlaceFeatures(UNDERCROFT, "The Undercroft");
  assert.deepEqual(by(features, "Boats"), { kind: "cover", label: "Boats", where: "west", spread: "few" });
  assert.deepEqual(by(features, "Water"), { kind: "water", label: "Water", where: "far", spread: "edge" });
  assert.equal(by(features, "Stair")?.where, "north");
  assert.equal(by(features, "Deep water"), undefined, "ankle-deep is not a flood");
  assert.equal(by(features, "Shallow water"), undefined);
});

await test("The flooded gallery at chest depth is deep water across the floor, with its door and its arch named.", () => {
  const features = readPlaceFeatures(GALLERY, "The Flooded Gallery");
  assert.deepEqual(by(features, "Deep water"), { kind: "water", label: "Deep water", where: "any", spread: "flood" });
  assert.ok(by(features, "Door"));
  assert.equal(by(features, "Arch")?.where, "far");
  assert.equal(features.filter((feature) => feature.kind === "water").length, 1, "one body of water");
});

await test("The scriptorium flooded to the knee is wading water, with shelves and a grid of reading desks; its name does not make it deep.", () => {
  const features = readPlaceFeatures(SCRIPTORIUM, "Flooded Scriptorium");
  assert.equal(by(features, "Shallow water")?.kind, "shallows");
  assert.equal(by(features, "Deep water"), undefined);
  assert.deepEqual(by(features, "Desk"), { kind: "cover", label: "Desk", where: "any", spread: "grid" });
  assert.equal(by(features, "Shelves")?.kind, "cover");
});

await test("The nave has its columns and pews and the altar at the far end; the bell chamber its water in the middle and the door at the near end.", () => {
  const nave = readPlaceFeatures(NAVE, "The Dry Nave");
  assert.equal(by(nave, "Pillars")?.kind, "pillar");
  assert.equal(by(nave, "Pews")?.kind, "cover");
  assert.deepEqual(by(nave, "Altar"), { kind: "cover", label: "Altar", where: "far", spread: "one" });
  assert.equal(nave.some((feature) => feature.kind === "water" || feature.kind === "shallows"), false, "a dry nave is dry");
  const bell = readPlaceFeatures(BELL, "Bell Chamber");
  assert.deepEqual(by(bell, "Water"), { kind: "water", label: "Water", where: "centre", spread: "pool" });
  assert.equal(by(bell, "Door")?.where, "near");
});

await test("Water that is somewhere else floods nothing: the dry room reached from the flooded gallery, the passage onto a half-flooded street.", () => {
  for (const [layout, name] of [[DRY_ROOM, "Vesh's Dry Room"], [CUT, "The Cut Passage"], [SIDE, "The Side Passage"]]) {
    const features = readPlaceFeatures(layout, name);
    assert.equal(features.some((feature) => feature.kind === "water" || feature.kind === "shallows"), false, `${name}: ${JSON.stringify(features)}`);
  }
  assert.deepEqual(readPlaceFeatures("", ""), []);
  // A layout in another language lays nothing, and the board is as before.
  assert.deepEqual(readPlaceFeatures("Eine überflutete Galerie aus schwarzem Ziegel, brusttief, mit einem Schreibtisch an der Westwand.", "Die Galerie"), []);
});

const board = (seed, scene = "dungeon") => generateBattleMap({ seed, scene, pcCount: 5, enemyCount: 1 });
const count = (terrain, ch) => [...terrain].filter((tile) => tile === ch).length;
const reachable = (map, terrain) => {
  const start = map.pcSpawns[0];
  const seen = new Set([start.y * map.width + start.x]);
  const queue = [start];
  while (queue.length) {
    const here = queue.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = here.x + dx;
      const y = here.y + dy;
      const index = y * map.width + x;
      if (x < 0 || y < 0 || x >= map.width || y >= map.height || seen.has(index) || "#|_&".includes(terrain[index])) continue;
      seen.add(index);
      queue.push({ x, y });
    }
  }
  return [...map.pcSpawns, ...map.enemySpawns].every((spot) => seen.has(spot.y * map.width + spot.x));
};

await test("Dressed, every one of forty boards keeps each combatant reachable and no blocker on a spawn, for all five of the run's fights.", () => {
  for (const [layout, name] of [[UNDERCROFT, "The Undercroft"], [GALLERY, "The Flooded Gallery"], [SCRIPTORIUM, "Flooded Scriptorium"], [NAVE, "The Dry Nave"], [BELL, "Bell Chamber"]]) {
    for (let seed = 1; seed <= 40; seed += 1) {
      const map = board(seed * 7919);
      const dressed = dressBoard(map, readPlaceFeatures(layout, name), seed);
      assert.equal(dressed.terrain.length, map.terrain.length);
      assert.ok(reachable(map, dressed.terrain), `${name} seed ${seed}: someone is walled in`);
      for (const spot of [...map.pcSpawns, ...map.enemySpawns]) {
        assert.ok(!"#|".includes(dressed.terrain[spot.y * map.width + spot.x]), `${name} seed ${seed}: a spawn is blocked`);
      }
      assert.deepEqual(dressBoard(map, readPlaceFeatures(layout, name), seed).terrain, dressed.terrain, "the same seed draws the same board");
    }
  }
});

// The browser seed's own room (scripts/browser/seed.mjs FLOW_LAYOUT), on the
// open ground a place with no scene word is drawn as. A board's seed is its
// fight's id, so these are boards a table can be dealt: about one in 900 of
// them lost the shelves, which failed the seed on CI (PR 1774, browser 2/6).
const READING_ROOM =
  "A long reading room of black brick. A heavy desk stands in the middle of the floor, and the door they came through is at the near end. A pool of still water has gathered in the east corner, and shelves line the far wall.";
const roomBoard = (seed) => {
  const map = generateBattleMap({ seed, scene: null, pcCount: 2, enemyCount: 1 });
  return { map, dressed: dressBoard(map, readPlaceFeatures(READING_ROOM, "The Scriptorium"), seed) };
};
const named = (dressed) => dressed.labels.map((label) => label.text).sort().join(", ");

await test("Shelves whose first squares would wall a combatant in stand on the next squares of their side, not nowhere.", () => {
  // On each of these the field's fence runs up the east side, and the first
  // shelves drawn there closed the way round it.
  for (const seed of [2048555423, 1487127432, 1719804383, 1870161000]) {
    const { map, dressed } = roomBoard(seed);
    assert.equal(named(dressed), "Desk, Door, Pool, Shelves", `seed ${seed}`);
    assert.ok(reachable(map, dressed.terrain), `seed ${seed}: someone is walled in`);
    const shelves = dressed.placed.find((feature) => feature.label === "Shelves");
    assert.ok(shelves.tiles.every((tile) => tile.x >= map.width - 4 && dressed.terrain[tile.y * map.width + tile.x] === "|"), `seed ${seed}: ${JSON.stringify(shelves)}`);
  }
});

await test("A board that already parts two combatants keeps the furniture that did not do it.", () => {
  // A fence from wall to wall, on an open field drawn by hand.
  const [width, height] = [20, 15];
  const terrain = Array.from({ length: width * height }, (_, index) => {
    const [x, y] = [index % width, Math.floor(index / width)];
    return x === 0 || y === 0 || x === width - 1 || y === height - 1 ? "#" : x === 5 ? "|" : ".";
  }).join("");
  const map = { width, height, terrain, pcSpawns: [{ x: 2, y: 4 }, { x: 2, y: 9 }], enemySpawns: [{ x: 16, y: 7 }] };
  assert.ok(!reachable(map, terrain));
  assert.equal(named(dressBoard(map, readPlaceFeatures(READING_ROOM, "The Scriptorium"), 7)), "Desk, Door, Pool, Shelves");
});

await test("A side with no room for a feature gives it the nearest ground that has: behind a fence, in a cave's rock, past a crowd.", () => {
  // The fence stands in the middle of the three squares along the east wall,
  // so no two free squares lie side by side there.
  const { map, dressed } = roomBoard(2356940625);
  assert.equal(named(dressed), "Desk, Door, Pool, Shelves");
  assert.ok(reachable(map, dressed.terrain));
  const shelves = dressed.placed.find((feature) => feature.label === "Shelves");
  assert.ok(shelves.tiles.every((tile) => tile.x >= map.width - 8), `the nearest ground, not any: ${JSON.stringify(shelves.tiles)}`);
  for (const [scene, pcCount, enemyCount] of [["dungeon", 2, 1], ["cave", 5, 4], ["dungeon", 8, 12], [null, 8, 12], ["forest", 5, 4]]) {
    for (const [layout, name] of [[READING_ROOM, "The Scriptorium"], [UNDERCROFT, "The Undercroft"], [NAVE, "The Dry Nave"]]) {
      const features = readPlaceFeatures(layout, name);
      for (let seed = 1; seed <= 100; seed += 1) {
        const ground = generateBattleMap({ seed: seed * 7919, scene, pcCount, enemyCount });
        const laid = dressBoard(ground, features, seed * 7919);
        assert.deepEqual(laid.labels.map((label) => label.text).sort(), features.map((feature) => feature.label).sort(), `${name} on ${scene ?? "open ground"}, ${pcCount} against ${enemyCount}, seed ${seed * 7919}`);
        assert.ok(reachable(ground, laid.terrain));
      }
    }
  }
});

await test("Rock over the whole side a pool is on: the pool lies on the nearest ground, and a door is named there.", () => {
  const [width, height] = [20, 15];
  const terrain = Array.from({ length: width * height }, (_, index) => {
    const [x, y] = [index % width, Math.floor(index / width)];
    return x === 0 || y === 0 || x >= 14 || y === height - 1 ? "#" : ".";
  }).join("");
  const map = { width, height, terrain, pcSpawns: [{ x: 2, y: 4 }], enemySpawns: [{ x: 9, y: 7 }] };
  const laid = dressBoard(map, readPlaceFeatures("A pool lies in the east corner. A door stands in the east wall.", "The Cellar"), 7);
  assert.equal(named(laid), "Door, Pool");
  const pool = laid.placed.find((feature) => feature.label === "Pool");
  assert.ok(pool.tiles.some((tile) => tile.x === 13) && pool.tiles.length <= 9, JSON.stringify(pool.tiles));
  assert.equal(laid.placed.find((feature) => feature.label === "Door").tiles[0].x, 13);
});

await test("A Huge creature that could get to the heroes still can among a grid of desks: a lane one square wide lets it nowhere.", () => {
  // Beside a hero (five feet), three squares a side, squeezing through two.
  const meets = (map, terrain, size) => {
    const solid = (x, y) => x < 0 || y < 0 || x >= map.width || y >= map.height || "#|_&".includes(terrain[y * map.width + x]);
    const fits = (x, y, side) => Array.from({ length: side * side }, (_, index) => !solid(x + (index % side), y + Math.floor(index / side))).every(Boolean);
    const from = map.enemySpawns[0];
    const off = (spot) => Math.max(Math.abs(spot.x - from.x), Math.abs(spot.y - from.y));
    const seats = Array.from(terrain, (_, index) => ({ x: index % map.width, y: Math.floor(index / map.width) })).filter((spot) => fits(spot.x, spot.y, size));
    const start = seats.sort((a, b) => off(a) - off(b))[0];
    if (!start) return false;
    const seen = new Set([start.y * map.width + start.x]);
    const queue = [start];
    while (queue.length) {
      const here = queue.pop();
      if (map.pcSpawns.some((hero) => hero.x >= here.x - 1 && hero.x < here.x + size && hero.y >= here.y - 1 && hero.y < here.y + size)) return true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = (here.y + dy) * map.width + here.x + dx;
        if (seen.has(key) || !fits(here.x + dx, here.y + dy, size - 1)) continue;
        seen.add(key);
        queue.push({ x: here.x + dx, y: here.y + dy });
      }
    }
    return false;
  };
  let shutOff = 0;
  for (const scene of [null, "dungeon", "tavern", "forest"]) {
    for (let seed = 1; seed <= 60; seed += 1) {
      const map = generateBattleMap({ seed: seed * 7919, scene, pcCount: 4, enemyCount: 1 });
      const features = readPlaceFeatures(SCRIPTORIUM, "Flooded Scriptorium");
      if (!meets(map, map.terrain, 3)) continue;
      const laid = dressBoard({ ...map, enemyFootprints: [3] }, features, seed * 7919);
      assert.ok(meets(map, laid.terrain, 3), `${scene ?? "open ground"}, seed ${seed * 7919}`);
      assert.ok(laid.labels.some((label) => label.text === "Desk"), "a desk stands all the same");
      shutOff += Number(!meets(map, dressBoard(map, features, seed * 7919).terrain, 3));
    }
  }
  assert.ok(shutOff > 20, "dressed as if it filled one square, it is shut off on many of these");
});

await test("Dressed, no board parts two combatants who could reach each other as it was drawn, on four kinds of ground.", () => {
  const ways = (map, terrain) => {
    const spawns = [...map.pcSpawns, ...map.enemySpawns];
    return spawns.map((from) => spawns.map((to) => Number(reachable({ ...map, pcSpawns: [from], enemySpawns: [to] }, terrain))).join("")).join(" ");
  };
  for (const [scene, pcCount, enemyCount] of [[null, 2, 1], ["dungeon", 5, 4], ["tavern", 4, 3], ["forest", 5, 4]]) {
    for (const [layout, name] of [[READING_ROOM, "The Scriptorium"], [UNDERCROFT, "The Undercroft"], [SCRIPTORIUM, "Flooded Scriptorium"], [NAVE, "The Dry Nave"]]) {
      for (let seed = 1; seed <= 150; seed += 1) {
        const map = generateBattleMap({ seed: seed * 7919, scene, pcCount, enemyCount });
        const dressed = dressBoard(map, readPlaceFeatures(layout, name), seed * 7919);
        assert.equal(ways(map, dressed.terrain), ways(map, map.terrain), `${name} on ${scene ?? "open ground"}, seed ${seed * 7919}`);
      }
    }
  }
});

await test("The gallery's board is water; the undercroft has cover on its west side and water on the far one; each feature has its label.", () => {
  const map = board(4242);
  const gallery = dressBoard(map, readPlaceFeatures(GALLERY, "The Flooded Gallery"), 9);
  assert.equal(count(gallery.terrain, "."), 0, "no dry floor is left in a hall flooded chest-deep");
  assert.ok(count(gallery.terrain, "~") > 100);
  assert.ok(gallery.labels.some((label) => label.text === "Deep water"));
  const undercroft = dressBoard(map, readPlaceFeatures(UNDERCROFT, "The Undercroft"), 9);
  const boats = undercroft.placed.find((feature) => feature.label === "Boats");
  assert.ok(boats && boats.tiles.every((tile) => tile.x <= 4), JSON.stringify(boats));
  assert.ok(boats.tiles.every((tile) => undercroft.terrain[tile.y * map.width + tile.x] === "|"), "boats are low cover");
  const water = undercroft.placed.find((feature) => feature.label === "Water");
  const partyWest = map.pcSpawns[0].x < map.enemySpawns[0].x;
  assert.ok(water && water.tiles.every((tile) => (partyWest ? tile.x >= map.width - 4 : tile.x <= 3)), "the black water is at the far end from the party");
  assert.match(placedFeaturesLine(undercroft.placed), /^The board holds what this place's layout names\. .*Boats at \(\d+,\d+\): half cover behind it, nothing walks through/);
  assert.equal(placedFeaturesLine([]), "");
});

const NAMES = ["Grusha", "Tobin Brackenhelm", "Ilvane", "Pip", "Vesh"];
const LABELS = ["Desk", "Door", "Shelves"];

await test("The run's own lines: Vesh behind the desk, Grusha at the doorway, Tobin in front of Vesh; a place the board lacks, or a sentence naming two others, places nobody.", () => {
  const said = readDeclaredPositions(
    [
      { speaker: null, text: "Ilvane stands at the desk with two pieces of paper in her hands." },
      { speaker: "Grusha", text: "\"Something heavy, dragging, coming this way. Behind the desk, Vesh.\" I step to the side of the doorway with my greataxe raised, to hit it as it crosses the threshold." },
      { speaker: "Tobin Brackenhelm", text: "Tobin casts Bless on Grusha, Ilvane and Pip as the dragging gets close, and stands in front of Vesh." },
      { speaker: "Pip", text: "Pip melts back behind the mooring post and goes still." },
    ],
    NAMES,
    LABELS,
  );
  const of = (who) => said.find((entry) => entry.who === who);
  assert.deepEqual(of("Vesh"), { who: "Vesh", relation: "behind", target: "Desk", person: false });
  assert.deepEqual(of("Grusha"), { who: "Grusha", relation: "at", target: "Door", person: false });
  assert.deepEqual(of("Tobin Brackenhelm"), { who: "Tobin Brackenhelm", relation: "front", target: "Vesh", person: true });
  assert.deepEqual(of("Ilvane"), { who: "Ilvane", relation: "at", target: "Desk", person: false }, "the narration's one named hero");
  assert.equal(of("Pip"), undefined, "the board holds no post");
  // Two others named in one sentence: nobody is moved on a guess.
  assert.deepEqual(readDeclaredPositions([{ speaker: "Pip", text: "Pip waves Grusha and Tobin back behind the desk." }], NAMES, LABELS), []);
  // Table talk about where things are places nobody either.
  assert.deepEqual(readDeclaredPositions([{ speaker: "Pip", text: "Pip keeps Vesh behind her." }], NAMES, LABELS), []);
});

await test("Placed: behind the desk is the side away from the foe, the doorway is its own square, and in front of Vesh is between her and the foe.", () => {
  const width = 12;
  const height = 9;
  const rows = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => (x === 0 || y === 0 || x === width - 1 || y === height - 1 ? "#" : ".")));
  rows[4][5] = "|";
  rows[4][6] = "|";
  const terrain = rows.map((row) => row.join("")).join("");
  const features = [{ label: "Desk", tiles: [{ x: 5, y: 4 }, { x: 6, y: 4 }] }, { label: "Door", tiles: [{ x: 1, y: 2 }] }];
  const spots = new Map([["Vesh", { x: 8, y: 6 }], ["Grusha", { x: 3, y: 6 }], ["Tobin", { x: 2, y: 7 }]]);
  const foe = [{ x: 10, y: 4 }];
  const moved = placeDeclared(
    [
      { who: "Vesh", relation: "behind", target: "Desk", person: false },
      { who: "Grusha", relation: "at", target: "Door", person: false },
      { who: "Tobin", relation: "front", target: "Vesh", person: true },
    ],
    { width, height, terrain },
    features,
    spots,
    foe,
  );
  const vesh = moved.get("Vesh");
  assert.ok(vesh && vesh.x === 4 && Math.abs(vesh.y - 4) <= 1, `Vesh is on the desk's far side from the foe: ${JSON.stringify(vesh)}`);
  assert.deepEqual(moved.get("Grusha"), { x: 1, y: 2 }, "the doorway itself");
  const tobin = moved.get("Tobin");
  assert.ok(tobin && Math.abs(tobin.x - vesh.x) <= 1 && Math.abs(tobin.y - vesh.y) <= 1 && tobin.x > vesh.x, `Tobin is beside Vesh, toward the foe: ${JSON.stringify(tobin)}`);
  assert.equal(new Set([...moved.values()].map((spot) => `${spot.x},${spot.y}`)).size, moved.size, "nobody shares a square");
  // With no free square behind it, the formation stands.
  const walled = placeDeclared([{ who: "Vesh", relation: "behind", target: "Shelves", person: false }], { width, height, terrain }, features, spots, foe);
  assert.equal(walled.size, 0);
});

await finish();
