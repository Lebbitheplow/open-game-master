// Converting a Universal VTT export into a terrain string.
//
// The whole reason this conversion is edge-based rather than tile-based is
// the corridor test below: a UVTT wall is a line between two tiles, and the
// naive reading rounds the walls on both sides of a one-tile corridor into
// the corridor itself and deletes it. Every other assertion here is a
// consequence of getting that right.
// See docs/workshop-plan.md phase 4.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { UVTT_MAX_POINTS, UVTT_SIZE, backdropDataUrl, nameFromFilename, parseUvtt } = await import(
  "../src/lib/battlemap/uvtt.ts"
);
const { TERRAIN, tileAt } = await import("../src/lib/battlemap/types.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const point = (x, y) => ({ x, y });
const file = (size, walls, extra = {}) => ({
  resolution: { map_size: point(size.x, size.y), pixels_per_grid: 100 },
  line_of_sight: walls,
  ...extra,
});

// A sealed room spanning tiles (2,2) to (5,5): its walls are the lines at
// x=2, x=6, y=2 and y=6, which is how the format stores a drawn room.
const ROOM_WALLS = [[point(2, 2), point(6, 2), point(6, 6), point(2, 6), point(2, 2)]];
const room = (extra) => parseUvtt(file({ x: 10, y: 8 }, ROOM_WALLS, extra));

// ---- the room keeps the size it was drawn ----

test("a drawn room becomes exactly the tiles it enclosed", () => {
  const result = room();
  assert.ok(!result.error, result.error);
  const { terrain, width } = result.map;
  for (let y = 2; y <= 5; y += 1) {
    for (let x = 2; x <= 5; x += 1) {
      assert.equal(tileAt(terrain, width, x, y), TERRAIN.floor, `${x},${y} should be open`);
    }
  }
});

test("everything outside the room is solid rock", () => {
  const { map } = room();
  assert.equal(tileAt(map.terrain, map.width, 1, 3), TERRAIN.wall);
  assert.equal(tileAt(map.terrain, map.width, 6, 3), TERRAIN.wall);
  assert.equal(tileAt(map.terrain, map.width, 3, 1), TERRAIN.wall);
  assert.equal(tileAt(map.terrain, map.width, 3, 6), TERRAIN.wall);
});

test("the room is not shifted a tile by the conversion", () => {
  // The failure mode of reading a wall LINE as a wall TILE: the room comes
  // out one narrower and one to the side of where it was drawn.
  const { map } = room();
  const open = [...map.terrain].filter((tile) => tile !== TERRAIN.wall).length;
  assert.equal(open, 16, `a 4x4 room should be 16 tiles, got ${open}`);
});

test("the map is the size the header said", () => {
  const { map } = room();
  assert.equal(map.width, 10);
  assert.equal(map.height, 8);
  assert.equal(map.terrain.length, 80);
});

// ---- the corridor, which is why this is edge-based ----

const CORRIDOR = [
  // The room, with a gap in its east wall where the corridor leaves.
  [point(2, 2), point(6, 2)],
  [point(6, 2), point(6, 3)],
  [point(6, 4), point(6, 6)],
  [point(6, 6), point(2, 6)],
  [point(2, 6), point(2, 2)],
  // A corridor exactly one tile tall, running east from the room.
  [point(6, 3), point(9, 3)],
  [point(6, 4), point(9, 4)],
  [point(9, 3), point(9, 4)],
];

test("a corridor one tile wide survives the conversion", () => {
  const result = parseUvtt(file({ x: 12, y: 8 }, CORRIDOR));
  assert.ok(!result.error, result.error);
  const { terrain, width } = result.map;
  for (let x = 6; x <= 8; x += 1) {
    assert.equal(
      tileAt(terrain, width, x, 3),
      TERRAIN.floor,
      `the corridor closed up at ${x},3`,
    );
  }
});

test("the corridor is walled on both sides, not widened", () => {
  const { map } = parseUvtt(file({ x: 12, y: 8 }, CORRIDOR));
  assert.equal(tileAt(map.terrain, map.width, 7, 2), TERRAIN.wall);
  assert.equal(tileAt(map.terrain, map.width, 7, 4), TERRAIN.wall);
});

test("the corridor actually joins the room", () => {
  const { map } = parseUvtt(file({ x: 12, y: 8 }, CORRIDOR));
  assert.equal(tileAt(map.terrain, map.width, 5, 3), TERRAIN.floor, "the room side is sealed");
  assert.equal(tileAt(map.terrain, map.width, 6, 3), TERRAIN.floor, "the mouth is sealed");
});

// ---- doors ----

// Two rooms with a single tile of rock between them at x=5.
const TWO_ROOMS = [
  [point(2, 2), point(5, 2), point(5, 6), point(2, 6), point(2, 2)],
  [point(6, 2), point(9, 2), point(9, 6), point(6, 6), point(6, 2)],
];

test("a portal between two open tiles becomes a door", () => {
  const result = parseUvtt(
    file({ x: 11, y: 8 }, TWO_ROOMS, { portals: [{ position: point(5.5, 3.5) }] }),
  );
  assert.ok(!result.error, result.error);
  assert.equal(tileAt(result.map.terrain, result.map.width, 5, 3), TERRAIN.door);
  assert.equal(tileAt(result.map.terrain, result.map.width, 4, 3), TERRAIN.floor);
  assert.equal(tileAt(result.map.terrain, result.map.width, 6, 3), TERRAIN.floor);
});

test("a portal buried in rock is left out and reported, not drawn", () => {
  const result = parseUvtt(
    file({ x: 11, y: 8 }, TWO_ROOMS, { portals: [{ position: point(0.5, 0.5) }] }),
  );
  assert.equal(tileAt(result.map.terrain, result.map.width, 0, 0), TERRAIN.wall);
  assert.ok(
    result.map.notes.some((note) => /doors did not land/i.test(note)),
    "the import said nothing about the door it dropped",
  );
});

test("a map with no doors says nothing about doors", () => {
  const { map } = room();
  assert.ok(!map.notes.some((note) => /doors/i.test(note)));
});

// ---- openings, which the file lists apart from its walls ----

const rows = (map) => Array.from({ length: map.height }, (_, y) => map.terrain.slice(y * map.width, (y + 1) * map.width));
const portal = (a, b, closed = true) => ({ position: point((a.x + b.x) / 2, (a.y + b.y) / 2), bounds: [a, b], closed });

// Every tile a creature can come to from (x, y), stepping diagonally as the
// engine lets it, through open ground and whatever else `through` names.
function reach(map, x, y, through = "") {
  const seen = new Set();
  const queue = [[x, y]];
  while (queue.length) {
    const [cx, cy] = queue.pop();
    const key = `${cx},${cy}`;
    if (seen.has(key) || !(TERRAIN.floor + through).includes(tileAt(map.terrain, map.width, cx, cy))) continue;
    seen.add(key);
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) queue.push([cx + dx, cy + dy]);
  }
  return seen;
}

// A house as Dungeon Alchemist draws one: off the grid, each wall its own
// line, a gap in them for the door in the south wall and the window in the
// east, and a yard around it.
const HOUSE = file(
  { x: 12, y: 11 },
  [
    [point(3.1, 2.9), point(8.05, 2.9)],
    [point(8.05, 2.9), point(8.05, 4.1)],
    [point(8.05, 5.2), point(8.05, 7.1)],
    [point(8.05, 7.1), point(6.2, 7.1)],
    [point(5.1, 7.1), point(3.1, 7.1)],
    [point(3.1, 7.1), point(3.1, 2.9)],
  ],
  { portals: [portal(point(5.1, 7.1), point(6.2, 7.1)), portal(point(8.05, 4.1), point(8.05, 5.2), false)] },
);

test("a house with a door to the outside is a house in a yard, not refused as open air", () => {
  const { map, error } = parseUvtt(HOUSE);
  assert.ok(!error, error);
  assert.deepEqual(rows(map), [
    "############",
    "#..........#",
    "#.#######..#",
    "#.#.....#..#",
    "#.#.....|..#",
    "#.#.....#..#",
    "#.#.....#..#",
    "#.###+###..#",
    "#..........#",
    "#..........#",
    "############",
  ]);
  // The rooms keep the size they were drawn, and the door is the only way in.
  assert.ok(!reach(map, 1, 1).has("5,5"), "a creature got into the house without the door");
  assert.ok(reach(map, 1, 1, TERRAIN.door).has("5,5"), "the door does not lead in");
  assert.ok(map.notes.some((note) => /1 window came across/.test(note)));
  assert.ok(!map.notes.some((note) => /did not land/.test(note)));
});

// Two rooms and one thin wall between them, a door in it.
const THIN = [
  [point(1, 1), point(10, 1), point(10, 6), point(1, 6), point(1, 1)],
  [point(5, 1), point(5, 3)],
  [point(5, 4), point(5, 6)],
];

test("a wall drawn between two rooms stands, and the door in it is a door", () => {
  const { map } = parseUvtt(file({ x: 11, y: 7 }, THIN, { portals: [portal(point(5, 3), point(5, 4))] }));
  // The deeper room gives the row of tiles the wall needs.
  assert.deepEqual(rows(map).slice(1, 6), ["#....#....#", "#....#....#", "#....+....#", "#....#....#", "#....#....#"]);
  assert.ok(!reach(map, 1, 1).has("8,3"));
  assert.ok(reach(map, 1, 1, TERRAIN.door).has("8,3"));
});

test("a passage one tile wide is not closed by the thin walls on both sides of it", () => {
  const walls = [
    [point(1, 1), point(10, 1), point(10, 7), point(1, 7), point(1, 1)],
    [point(1, 3), point(10, 3)],
    [point(1, 4), point(10, 4)],
  ];
  const { map } = parseUvtt(file({ x: 11, y: 8 }, walls));
  assert.equal(rows(map)[3], "#.........#", "the passage closed up");
  assert.ok(!reach(map, 1, 3).has("5,1") && !reach(map, 1, 3).has("5,5"), "a wall beside the passage is missing");
});

test("a wall between two passages one tile wide is left out and reported", () => {
  const walls = [
    [point(1, 1), point(10, 1), point(10, 3), point(1, 3), point(1, 1)],
    [point(1, 2), point(10, 2)],
  ];
  const { map } = parseUvtt(file({ x: 11, y: 5 }, walls));
  assert.deepEqual(rows(map).slice(1, 3), ["#.........#", "#.........#"]);
  assert.ok(map.notes.some((note) => /9 squares of wall stood between two passages/.test(note)));
});

test("an outline drawn at a slant stays closed", () => {
  // Each line used to block only the grid lines it crossed and none it ran
  // along, so a wall a hair off level let everything through.
  const cave = [[point(2.2, 1.7), point(9.4, 2.4), point(8.7, 7.3), point(1.6, 6.8), point(2.2, 1.7)]];
  const { map, error } = parseUvtt(file({ x: 12, y: 9 }, cave));
  assert.ok(!error, error);
  assert.equal(tileAt(map.terrain, map.width, 5, 4), TERRAIN.floor);
  assert.equal(tileAt(map.terrain, map.width, 10, 4), TERRAIN.wall);
  assert.ok(!map.notes.some((note) => /outside the walls is open/i.test(note)));
});

test("rocks outlined in a field are solid and the field is not", () => {
  const rock = (x, y, size) => [point(x, y), point(x + size, y), point(x + size, y + size), point(x, y + size), point(x, y)];
  const { map } = parseUvtt(file({ x: 14, y: 9 }, [rock(2, 2, 3), rock(8, 2, 2), rock(7, 5, 3)]));
  assert.equal(tileAt(map.terrain, map.width, 3, 3), TERRAIN.wall);
  assert.equal(tileAt(map.terrain, map.width, 8, 6), TERRAIN.wall);
  assert.equal(tileAt(map.terrain, map.width, 6, 4), TERRAIN.floor);
  assert.ok(reach(map, 1, 1).has("12,7"));
});

test("a pillar in a hall is solid, and a larger room with no way in keeps its floor", () => {
  const hall = [point(1, 1), point(13, 1), point(13, 8), point(1, 8), point(1, 1)];
  const pillar = [point(3, 3), point(4, 3), point(4, 4), point(3, 4), point(3, 3)];
  const secret = [point(8, 3), point(11, 3), point(11, 6), point(8, 6), point(8, 3)];
  const { map } = parseUvtt(file({ x: 14, y: 9 }, [hall, pillar, secret]));
  assert.equal(rows(map)[3].slice(1, 6), "..#..", "the pillar took more than its own tile");
  assert.equal(tileAt(map.terrain, map.width, 9, 4), TERRAIN.floor, "the secret room was filled in");
  assert.ok(!reach(map, 1, 1).has("9,4"));
});

test("a door off the edge of the map opens no ground, and is reported", () => {
  const walls = [[point(4, 7), point(1, 7), point(1, 1), point(9, 1), point(9, 7), point(5, 7)]];
  const { map } = parseUvtt(file({ x: 10, y: 8 }, walls, { portals: [portal(point(4, 7), point(5, 7))] }));
  assert.ok(!map.notes.some((note) => /outside the walls is open/i.test(note)));
  assert.ok(map.notes.some((note) => /1 of 1 doors did not land/.test(note)));
});

test("portals that are not portals are ignored", () => {
  for (const portals of [null, {}, "x", [null, 7, {}, { bounds: "x" }, { bounds: [point(1, 1)] }, { bounds: [point(1, 1), point(NaN, 2)] }]]) {
    assert.ok(!room({ portals }).error, JSON.stringify(portals));
  }
});

// ---- what the DM is told ----

test("the import always says the walls are the ones in the file", () => {
  // The backdrop is a picture; the walls that stop a rogue are these. That
  // is the one thing a DM has to know before playing on an import.
  const { map } = room();
  assert.ok(map.notes.length);
  assert.match(map.notes[0], /walls/i);
});

// ---- lights ----

test("lights come across and the map starts dark", () => {
  const result = room({ lights: [{ position: point(3.5, 3.5), range: 4 }] });
  assert.equal(result.map.lights.length, 1);
  assert.deepEqual(result.map.lights[0], { x: 3, y: 3, brightRadius: 4, dimRadius: 8 });
  assert.equal(result.map.ambient, "dark");
});

test("a map with no lights starts lit, because nothing would ever be seen", () => {
  assert.equal(room().map.ambient, "bright");
});

test("a light outside the map is dropped rather than clamped onto it", () => {
  const result = room({ lights: [{ position: point(99, 99), range: 4 }] });
  assert.equal(result.map.lights.length, 0);
});

// ---- the origin ----

test("a map whose origin is not zero is shifted into place", () => {
  const shifted = ROOM_WALLS.map((line) => line.map((p) => point(p.x + 10, p.y + 20)));
  const result = parseUvtt({
    resolution: { map_origin: point(10, 20), map_size: point(10, 8) },
    line_of_sight: shifted,
  });
  assert.ok(!result.error, result.error);
  assert.equal(tileAt(result.map.terrain, result.map.width, 3, 3), TERRAIN.floor);
});

// ---- the border ----

test("the border is walled even when a room runs into it", () => {
  // Movement and the fog projection both assume a token cannot walk off the
  // grid, the same promise the generator makes.
  const edgeRoom = [[point(0, 0), point(6, 0), point(6, 6), point(0, 6), point(0, 0)]];
  const result = parseUvtt(file({ x: 10, y: 8 }, edgeRoom));
  assert.ok(!result.error, result.error);
  for (let x = 0; x < result.map.width; x += 1) {
    assert.equal(tileAt(result.map.terrain, result.map.width, x, 0), TERRAIN.wall);
  }
  assert.equal(tileAt(result.map.terrain, result.map.width, 0, 3), TERRAIN.wall);
});

// ---- refusals ----

test("a file with no map size is refused", () => {
  assert.match(parseUvtt({}).error, /not a Universal VTT/i);
});

test("a file with no wall geometry is refused", () => {
  assert.match(parseUvtt(file({ x: 10, y: 8 }, [])).error, /nothing to stop anyone/i);
});

test("walls that enclose nothing stand in open ground instead of being refused", () => {
  // A fence across a field. This was refused: the flood from outside reached
  // every tile, and every one of them would have been rock.
  const { map, error } = parseUvtt(file({ x: 10, y: 8 }, [[point(3, 4), point(7, 4)]]));
  assert.ok(!error, error);
  assert.deepEqual(rows(map).slice(1, 7), ["#........#", "#........#", "#..####..#", "#........#", "#........#", "#........#"]);
  assert.ok(map.notes.some((note) => /outside the walls is open/i.test(note)));
});

test("a map larger than this engine runs is refused by size, not truncated", () => {
  const huge = parseUvtt(file({ x: UVTT_SIZE.max + 1, y: 10 }, ROOM_WALLS));
  assert.match(huge.error, /tiles a side/i);
});

test("a map too small to stand on is refused", () => {
  assert.ok(parseUvtt(file({ x: 2, y: 2 }, ROOM_WALLS)).error);
});

// ---- diagonal walls ----

test("a diagonal wall becomes a staircase rather than a crash", () => {
  const diagonal = [
    [point(2, 2), point(6, 2), point(6, 6), point(2, 6), point(2, 2)],
    [point(2, 2), point(6, 6)],
  ];
  const result = parseUvtt(file({ x: 10, y: 8 }, diagonal));
  assert.ok(!result.error, result.error);
  assert.equal(result.map.terrain.length, 80);
});

// ---- what one file may cost ----
// The work used to follow the file's coordinates rather than the board: a
// wall a billion units long was a billion loop turns on the server's one
// event loop. Only the stretch over the board is walked now.

const timed = (fn) => {
  const started = Date.now();
  const value = fn();
  return { value, ms: Date.now() - started };
};

// A thousand of them: the old walk took minutes over these, a turn per unit.
const many = (line) => Array.from({ length: 1_000 }, () => line);

test("straight walls running far off the board convert like ones that stop at its edge", () => {
  const longWall = timed(() => parseUvtt(file({ x: 10, y: 8 }, [...ROOM_WALLS, ...many([point(-900_000, 4), point(900_000, 4)])])));
  const shortWall = parseUvtt(file({ x: 10, y: 8 }, [...ROOM_WALLS, [point(0, 4), point(10, 4)]]));
  assert.ok(!longWall.value.error, longWall.value.error);
  assert.equal(longWall.value.map.terrain, shortWall.map.terrain);
  assert.ok(longWall.ms < 1_000, `took ${longWall.ms}ms`);
});

test("diagonal walls running far off the board are walked only where they cross it", () => {
  const { value, ms } = timed(() =>
    parseUvtt(file({ x: 10, y: 8 }, [...ROOM_WALLS, ...many([point(-900_000, -900_000), point(900_000, 900_000)])])),
  );
  assert.ok(!value.error, value.error);
  // The room is still there: the diagonal runs through it, so some of it
  // stays floor on either side of the staircase.
  assert.ok(value.map.terrain.includes(TERRAIN.floor));
  assert.ok(ms < 1_000, `took ${ms}ms`);
});

test("walls millions of tiles from the map are refused", () => {
  const result = parseUvtt(file({ x: 10, y: 8 }, [...ROOM_WALLS, [point(0, 0), point(1_000_001, 0)]]));
  assert.match(result.error ?? "", /millions of tiles/);
});

test("more wall points than any drawing has are refused", () => {
  const crowd = [Array.from({ length: UVTT_MAX_POINTS }, () => point(3, 3))];
  assert.match(parseUvtt(file({ x: 10, y: 8 }, [...ROOM_WALLS, ...crowd])).error ?? "", /wall points/);
});

test("geometry no map could hold is refused at the work budget, quickly", () => {
  // Diagonals zig-zagging across the whole board, as many as the point cap
  // allows: the most work a file under the other limits can ask for.
  const zigzag = Array.from({ length: UVTT_MAX_POINTS - 10 }, (_, i) => (i % 2 ? point(64, 60) : point(0, 0)));
  const { value, ms } = timed(() => parseUvtt(file({ x: 64, y: 64 }, [...ROOM_WALLS, zigzag])));
  assert.match(value.error ?? "", /far more wall geometry/);
  assert.ok(ms < 3_000, `took ${ms}ms`);
});

// ---- the picture ----

test("raw base64 becomes a PNG data url the upload route accepts", () => {
  const art = backdropDataUrl({ image: "A".repeat(64) });
  assert.equal(art.type, "image/png");
  assert.match(art.dataUrl, /^data:image\/png;base64,/);
});

test("a file that already carries a prefix is believed", () => {
  const art = backdropDataUrl({ image: `data:image/webp;base64,${"A".repeat(64)}` });
  assert.equal(art.type, "image/webp");
});

test("a file with no picture is not an error, it is just walls", () => {
  assert.equal(backdropDataUrl({}), null);
  assert.equal(backdropDataUrl({ image: "" }), null);
});

test("the filename is the only name a UVTT export carries", () => {
  assert.equal(nameFromFilename("the_flooded_crypt.dd2vtt"), "the flooded crypt");
  assert.equal(nameFromFilename("Keep-Level-2.uvtt"), "Keep Level 2");
  assert.equal(nameFromFilename(".dd2vtt"), "Imported map");
});

console.log(`map uvtt: ${passed} assertions passed.`);
