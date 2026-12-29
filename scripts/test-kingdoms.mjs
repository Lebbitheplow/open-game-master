// Kingdoms on the region map (issue 1590): the land each one holds, what the
// GM is told of it, and the state borders an Azgaar map brings.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const kingdoms = await import("../src/lib/overworld/kingdoms.ts");
const { regionLines, borderCrossedNote } = await import("../src/lib/overworld/region-prompt-logic.ts");
const { importAzgaar } = await import("../src/lib/overworld/azgaar.ts");
const { slimMapJson } = await import("../src/lib/overworld/azgaar-json.ts");
const { EMPTY_KINGDOMS, NO_KINGDOM, KINGDOM_LIMITS } = kingdoms;

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}
const t = (key) => key;

const WIDTH = 20;
const HEIGHT = 10;
const terrain = Array.from({ length: WIDTH * HEIGHT }, (_, index) => (index % WIDTH < 18 ? "p" : "w")).join("");
const named = (...names) => names.reduce((so, name) => kingdoms.nameKingdom(so, { name }), EMPTY_KINGDOMS);
const paint = (so, strokes, extra = {}) => {
  const painted = kingdoms.paintKingdoms(t, { kingdoms: so, terrain, width: WIDTH, height: HEIGHT, strokes, ...extra });
  assert.ok(!("error" in painted), painted.error);
  return painted.kingdoms;
};
// Vell holds the left eight columns, Dorn the ten from the eighth on.
const two = () => {
  const so = named("Kingdom of Vell", "Dorn");
  const [vell, dorn] = so.list;
  const grid = Array.from({ length: WIDTH * HEIGHT }, (_, index) => (index % WIDTH < 8 ? vell.id : index % WIDTH < 18 ? dorn.id : ".")).join("");
  return { ...so, grid };
};

test("a kingdom is named, renamed and coloured apart from its neighbours", () => {
  const so = named("Vell", "Dorn");
  assert.notEqual(so.list[0].id, so.list[1].id);
  assert.notEqual(so.list[0].color, so.list[1].color);
  assert.equal(kingdoms.nameKingdom(so, { id: so.list[0].id, name: " Old   Vell " }).list[0].name, "Old Vell");
  assert.equal(kingdoms.nameKingdom(so, { id: "z", name: "Ghost" }), null);
  assert.equal(kingdoms.nameKingdom(so, { name: "  " }), null);
  const full = named(...Array.from({ length: KINGDOM_LIMITS.count }, (_, index) => `Land ${index}`));
  assert.equal(kingdoms.nameKingdom(full, { name: "One more" }), null);
});

test("a stroke claims land and leaves the sea, unless it is asked for", () => {
  const so = named("Vell");
  const id = so.list[0].id;
  const coast = paint(so, [{ x: 17, y: 5, kingdom: id, radius: 2 }]);
  assert.equal(kingdoms.kingdomAt(coast, WIDTH, { x: 16, y: 5 }).name, "Vell");
  assert.equal(kingdoms.kingdomAt(coast, WIDTH, { x: 18, y: 5 }), null, "the sea was claimed");
  const sea = paint(so, [{ x: 17, y: 5, kingdom: id, radius: 2 }], { sea: true });
  assert.equal(kingdoms.kingdomAt(sea, WIDTH, { x: 18, y: 5 }).name, "Vell");
  // Sea claimed once can be given up by a stroke that starts on land.
  const back = paint(sea, [{ x: 17, y: 5, kingdom: NO_KINGDOM, radius: 2 }]);
  assert.equal(back.grid, "", "no land held is no grid");
  assert.match(kingdoms.paintKingdoms(t, { kingdoms: so, terrain, width: WIDTH, height: HEIGHT, strokes: [{ x: 1, y: 1, kingdom: "Q" }] }).error, /no longer/);
});

test("a kingdom taken off gives its land up", () => {
  const so = two();
  const left = kingdoms.dropKingdom(so, so.list[0].id);
  assert.deepEqual(left.list.map((kingdom) => kingdom.name), ["Dorn"]);
  assert.equal(kingdoms.kingdomAt(left, WIDTH, { x: 2, y: 2 }), null);
  assert.equal(kingdoms.kingdomAt(left, WIDTH, { x: 9, y: 2 }).name, "Dorn");
});

test("a stored map is read back whole, and a broken one claims nothing", () => {
  const so = two();
  assert.deepEqual(kingdoms.normalizeKingdoms(JSON.parse(JSON.stringify(so)), WIDTH, HEIGHT), so);
  assert.equal(kingdoms.normalizeKingdoms(so, WIDTH + 1, HEIGHT).grid, "", "a grid of another size");
  assert.deepEqual(kingdoms.normalizeKingdoms(null, 4, 4), EMPTY_KINGDOMS);
  assert.deepEqual(kingdoms.normalizeKingdoms({ list: "x" }, 4, 4), EMPTY_KINGDOMS);
  // Land marked for nobody on the list is nobody's.
  assert.equal(kingdoms.normalizeKingdoms({ list: [{ id: "A", name: "Vell", color: "red" }], grid: "ZZZA" }, 2, 2).grid, "...A");
});

test("a map of another size keeps the land that still fits", () => {
  const wider = kingdoms.fitKingdoms(two(), { width: WIDTH, height: HEIGHT }, { width: 30, height: 12 });
  assert.equal(wider.grid.length, 360);
  assert.equal(kingdoms.kingdomAt(wider, 30, { x: 7, y: 9 }).name, "Kingdom of Vell");
  assert.equal(kingdoms.kingdomAt(wider, 30, { x: 8, y: 9 }).name, "Dorn");
  assert.equal(kingdoms.kingdomAt(wider, 30, { x: 25, y: 2 }), null);
});

test("each kingdom is drawn with its own border, and named on its mainland", () => {
  const so = named("Vell");
  const id = so.list[0].id;
  // A mainland of 3 by 3 and an island of one tile.
  const grid = Array.from({ length: 100 }, (_, index) => {
    const [x, y] = [index % 10, Math.floor(index / 10)];
    return (x < 3 && y < 3) || (x === 9 && y === 9) ? id : ".";
  }).join("");
  const [shape] = kingdoms.kingdomShapes({ ...so, grid }, 10, 10);
  assert.equal(shape.tiles, 10);
  assert.equal(shape.edges.length, 12 + 4);
  assert.equal(shape.runs.length, 4);
  assert.deepEqual(shape.seats[0], { x: 1, y: 1 });
  assert.equal(shape.seats.length, 9, "the name may stand anywhere on the mainland, never on the island");
});

test("the GM is told whose land it is, the borders near, and the names close by", () => {
  const map = {
    width: WIDTH,
    height: HEIGHT,
    kingdoms: two(),
    paths: [
      { id: "1", kind: "road", label: "Kingsway", points: [{ x: 0, y: 5 }, { x: 15, y: 5 }] },
      { id: "2", kind: "river", label: "Farwater", points: [{ x: 17, y: 0 }, { x: 17, y: 9 }] },
      { id: "3", kind: "road", label: "", points: [{ x: 3, y: 3 }, { x: 4, y: 4 }] },
    ],
    labels: [{ id: "l", x: 5, y: 6, text: "The Low Fens", size: "small" }],
  };
  const lines = regionLines({ map, at: { x: 4, y: 5 }, places: [{ name: "Redfort", at: { x: 12, y: 5 } }, { name: "Mill", at: { x: 2, y: 2 } }] });
  assert.deepEqual(lines, [
    "Kingdom here: Kingdom of Vell. Nearest others: Dorn (east).",
    "Across a border: Redfort in Dorn.",
    "Close by on the region map: Kingsway (road), The Low Fens.",
  ]);
  assert.match(regionLines({ map, at: { x: 7, y: 5 }, places: [] })[0], /Dorn \(east, at the border\)/);
  assert.match(regionLines({ map, at: { x: 19, y: 5 }, places: [] })[0], /none, unclaimed land/);
  // A map nobody has drawn on costs the prompt nothing.
  assert.deepEqual(regionLines({ map: { ...map, kingdoms: EMPTY_KINGDOMS, paths: [], labels: [] }, at: { x: 4, y: 5 }, places: [] }), []);
});

test("a walk over a border is said once, and one inside a kingdom is not", () => {
  const map = { width: WIDTH, kingdoms: two() };
  assert.equal(borderCrossedNote(map, { x: 2, y: 2 }, { x: 12, y: 2 }), " This place is in Dorn; the party has left Kingdom of Vell.");
  assert.equal(borderCrossedNote(map, { x: 2, y: 2 }, { x: 3, y: 2 }), "");
  assert.match(borderCrossedNote(map, { x: 12, y: 2 }, { x: 19, y: 2 }), /left Dorn/);
  assert.equal(borderCrossedNote({ width: WIDTH, kingdoms: EMPTY_KINGDOMS }, { x: 2, y: 2 }, { x: 12, y: 2 }), "");
});

// Ten by ten cells over 100 by 100 map pixels, as the full JSON export
// writes them: the left half is state 1's land, the next three columns state
// 2's, and the rest sea.
const stateAt = (column) => (column < 5 ? 1 : column < 8 ? 2 : 0);
function fullExport(extra = {}) {
  const cells = [];
  for (let row = 0; row < 10; row += 1) {
    for (let column = 0; column < 10; column += 1) {
      cells.push({ i: row * 10 + column, p: [column * 10 + 5, row * 10 + 5], h: column < 8 ? 40 : 5, biome: 4, state: stateAt(column), koppen: "Cfb" });
    }
  }
  return {
    info: { version: "1", mapName: "Test", width: 100, height: 100 },
    settings: { options: { a: 1 } },
    mapCoordinates: { latN: 40, latS: 20, latT: 20, lonW: -30, lonE: 0, lonT: 30 },
    pack: {
      cells,
      states: [
        { i: 0, name: "Neutrals" },
        { i: 1, name: "Vell", fullName: "Kingdom of Vell", color: "#66C2A5", coa: { t1: "gules" } },
        { i: 2, name: "Dorn", color: "url(#hatch)" },
        { i: 3, removed: true },
      ],
      burgs: [
        0,
        { i: 1, name: "Harrow", x: 15, y: 15, capital: 1, population: 9, state: 1, type: "River" },
        { i: 2, name: "Gull", x: 72, y: 85, capital: 0, population: 3, state: 2, type: "Naval" },
        { i: 3, name: "Gone", x: 5, y: 5, removed: true },
      ],
      rivers: [{ i: 1, name: "Ash", cells: [1, 11, 21, -1], length: 30 }],
      routes: [
        { i: 0, group: "trails", points: [[5, 5, 0], [15, 15, 11]] },
        { i: 1, group: "roads", points: [[15, 15, 11], [72, 85, 87]] },
        { i: 2, group: "searoutes", points: [[90, 5, 9], [95, 95, 99]] },
      ],
      ...extra,
    },
    grid: { cells: [{ i: 0 }] },
  };
}
const size = { width: 40, height: 20 };

function checkWhole(read) {
  assert.ok(!("error" in read), read.error);
  assert.deepEqual(read.kingdoms.list.map((kingdom) => kingdom.name), ["Kingdom of Vell", "Dorn"]);
  assert.equal(read.kingdoms.list[0].color, "#66c2a5");
  assert.match(read.kingdoms.list[1].color, /^#[0-9a-f]{6}$/);
  // North is up: the first row is the export's first row.
  assert.equal(kingdoms.kingdomAt(read.kingdoms, 40, { x: 2, y: 0 }).name, "Kingdom of Vell");
  assert.equal(kingdoms.kingdomAt(read.kingdoms, 40, { x: 25, y: 10 }).name, "Dorn");
  assert.equal(kingdoms.kingdomAt(read.kingdoms, 40, { x: 38, y: 10 }), null, "the sea is nobody's");
  assert.deepEqual(read.places.map((place) => [place.name, place.blurb]), [
    ["Harrow", "The capital of Kingdom of Vell."],
    ["Gull", "A naval settlement."],
  ]);
  assert.deepEqual(read.places[0].at, { x: 6, y: 3 });
  assert.deepEqual(read.paths.map((path) => path.kind), ["road", "road", "river"]);
  // The road before the trail, though the file lists the trail first.
  assert.deepEqual(read.paths[0].points[0], { x: 6, y: 3 });
  assert.deepEqual(read.summary, { cells: 100, burgs: 2, rivers: 1, routes: 2, kingdoms: 2, unnamed: 0 });
}

test("the full JSON export brings the land, the towns and the kingdoms by name", () => {
  const content = JSON.stringify(fullExport());
  checkWhole(importAzgaar([content], size, size));
  // Cut down on the device first, it reads the same and leaves the rest behind.
  const slim = slimMapJson(content);
  checkWhole(importAzgaar([slim], size, size));
  assert.ok(!/koppen|settings|gules|Test/.test(slim));
  // Other files are sent as they are.
  assert.equal(slimMapJson("not json"), "not json");
  assert.equal(slimMapJson('{"type":"FeatureCollection","features":[]}'), '{"type":"FeatureCollection","features":[]}');
});

function cellsFile(withState) {
  const world = fullExport();
  const { latN, latT, lonW, lonT } = world.mapCoordinates;
  const place = (x, y) => [lonW + (x / 100) * lonT, latN - (y / 100) * latT];
  return JSON.stringify({
    type: "FeatureCollection",
    features: world.pack.cells.map((cell) => {
      const [x, y] = [cell.p[0] - 5, cell.p[1] - 5];
      const ring = [place(x, y), place(x + 10, y), place(x + 10, y + 10), place(x, y + 10), place(x, y)];
      return { type: "Feature", geometry: { type: "Polygon", coordinates: [ring] }, properties: { id: cell.i, height: cell.h, biome: cell.biome, ...(withState ? { state: cell.state } : {}) } };
    }),
  });
}

test("the Cells file alone draws the borders, and says the names are missing", () => {
  const read = importAzgaar([cellsFile(true)], size, size);
  assert.deepEqual(read.kingdoms.list.map((kingdom) => kingdom.name), ["Kingdom 1", "Kingdom 2"]);
  assert.equal(read.summary.unnamed, 2);
  // One that says nothing of who holds the land leaves what is drawn alone.
  assert.equal(importAzgaar([cellsFile(false)], size, size).kingdoms, null);
});

test("the minimal JSON names what the Cells file draws", () => {
  const minimal = fullExport();
  delete minimal.pack.cells;
  delete minimal.grid;
  const read = importAzgaar([JSON.stringify(minimal), cellsFile(true)], size, size);
  assert.deepEqual(read.kingdoms.list.map((kingdom) => kingdom.name), ["Kingdom of Vell", "Dorn"]);
  assert.deepEqual(read.places[0].at, { x: 6, y: 3 }, "a town in map pixels lands on land in degrees");
  // On its own it draws no land, and the refusal says what would.
  assert.match(importAzgaar([JSON.stringify(minimal)], size, size).error, /full export/);
});

test("past the ceiling the smallest states stay behind", () => {
  const states = Array.from({ length: 101 }, (_, i) => ({ i, name: `State ${i}` }));
  const world = fullExport({ states });
  world.pack.cells.forEach((cell) => {
    cell.h = 40;
    // State 1 holds half the map, the others a cell each.
    cell.state = cell.i < 50 ? 1 : cell.i;
  });
  const read = importAzgaar([JSON.stringify(world)], size, size);
  assert.equal(read.kingdoms.list.length, KINGDOM_LIMITS.count);
  assert.equal(read.kingdoms.list[0].name, "State 1");
});

console.log(`test-kingdoms: ${passed} passed`);
