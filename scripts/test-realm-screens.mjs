// The play table's realm screens (issue 1352): what the map decides about
// realms before React draws it. A single-realm table offers no switcher; the
// trail runs from the world down; a way to another realm is marked beside its
// place and leans to the nearest edge, never drawn across the map; the danger
// presets read back; the party's first realm is remembered, not announced;
// and the area list groups by realm in tree order.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const {
  DANGER_PRESETS,
  crossingHasMiles,
  dangerPresetOf,
  exitAt,
  exitMarks,
  groupByRealm,
  partOfChoices,
  realmArrival,
  realmTrail,
  realmTree,
  spansRealms,
} = await import("../src/lib/realms/realm-screen-logic.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const home = { id: "", name: "", kind: "realm", parentId: "" };
const world = { id: "r_world", name: "Oros", kind: "world", parentId: "" };
const east = { id: "r_east", name: "The Ashlands", kind: "continent", parentId: "r_world" };
const isle = { id: "r_isle", name: "Gull Rock", kind: "island", parentId: "r_east" };
const plane = { id: "r_plane", name: "The Glass Deep", kind: "plane", parentId: "" };

test("one realm is no switcher; two are", () => {
  assert.equal(spansRealms([home]), false);
  assert.equal(spansRealms([]), false);
  assert.equal(spansRealms(undefined), false);
  assert.equal(spansRealms([home, plane]), true);
});

test("the trail runs from the world down to the realm on screen", () => {
  const realms = [home, world, east, isle, plane];
  assert.deepEqual(realmTrail(realms, "r_isle").map((realm) => realm.id), ["r_world", "r_east", "r_isle"]);
  assert.deepEqual(realmTrail(realms, "r_plane").map((realm) => realm.id), ["r_plane"]);
  // "" is no parent, so nothing sits under the home realm by accident.
  assert.deepEqual(realmTrail(realms, "").map((realm) => realm.id), [""]);
  // A parent a player may not see is not named.
  assert.deepEqual(realmTrail([home, east, isle], "r_isle").map((realm) => realm.id), ["r_east", "r_isle"]);
  // A loop a hand edit made ends where it closes.
  const a = { id: "a", name: "A", kind: "realm", parentId: "b" };
  const b = { id: "b", name: "B", kind: "realm", parentId: "a" };
  assert.equal(realmTrail([a, b], "a").length, 2);
});

test("the tree lists each realm after the one it is part of", () => {
  const tree = realmTree([home, isle, plane, east, world]);
  assert.deepEqual(
    tree.map(({ realm, depth }) => `${realm.id}:${depth}`),
    [":0", "r_plane:0", "r_world:0", "r_east:1", "r_isle:2"],
  );
  const a = { id: "a", name: "A", kind: "realm", parentId: "b" };
  const b = { id: "b", name: "B", kind: "realm", parentId: "a" };
  assert.equal(realmTree([a, b]).length, 2, "a loop is still listed, flat");
});

test("a realm is never offered as part of itself or of a realm under it", () => {
  const choices = partOfChoices([home, world, east, isle, plane], "r_world").map((realm) => realm.id);
  assert.deepEqual(choices, ["r_plane"], "the home realm's id means none, so it is not a choice");
  assert.ok(partOfChoices([home, world, east, isle, plane], "r_isle").some((realm) => realm.id === "r_east"));
});

test("danger presets read back, and any other share is custom", () => {
  assert.deepEqual(DANGER_PRESETS.map((preset) => preset.value), [50, 100, 150, 250]);
  assert.equal(dangerPresetOf(100), "usual");
  assert.equal(dangerPresetOf(250), "deadly");
  assert.equal(dangerPresetOf(175), "custom");
  assert.equal(dangerPresetOf(0), "custom");
});

test("a voyage or a pass has miles; a portal or a circle does not", () => {
  assert.equal(crossingHasMiles("sea"), true);
  assert.equal(crossingHasMiles("road"), true);
  assert.equal(crossingHasMiles("portal"), false);
  assert.equal(crossingHasMiles("circle"), false);
});

const exit = (id, place, kind = "sea") => ({ id, kind, place, toRealm: "r_east", toRealmName: "The Ashlands", toPlace: "", miles: 400, known: true });

test("a way off the map is marked beside its place, leaning to the nearest edge", () => {
  const size = { width: 60, height: 40 };
  const places = [{ name: "Saltmarsh Quay", anchor: { x: 55, y: 20 } }, { name: "Hollow Gate", anchor: { x: 30, y: 3 } }];
  const [quay, gate] = exitMarks([exit("x1", "Saltmarsh Quay"), exit("x2", "hollow gate", "portal")], places, size);
  // The quay is nearest the east edge: the ship marker sits east of it.
  assert.ok(quay.x > 55.5 && Math.abs(quay.y - 20.5) < 0.01, JSON.stringify(quay));
  assert.deepEqual(quay.from, { x: 55.5, y: 20.5 });
  // The gate is nearest the north edge, and names match whatever the case.
  assert.ok(gate.y < 3.5 && Math.abs(gate.x - 30.5) < 0.01, JSON.stringify(gate));
  // Never past the map's edge, and never further than a short step: a
  // marker, not a road across the map.
  for (const mark of [quay, gate]) {
    assert.ok(mark.x >= 0.5 && mark.x <= size.width - 0.5 && mark.y >= 0.5 && mark.y <= size.height - 0.5);
    assert.ok(Math.hypot(mark.x - mark.from.x, mark.y - mark.from.y) < 3);
  }
});

test("several ways from one place stand side by side; a way with no dot waits at the edge", () => {
  const size = { width: 60, height: 40 };
  const places = [{ name: "Quay", anchor: { x: 50, y: 20 } }];
  const marks = exitMarks([exit("a", "Quay"), exit("b", "Quay"), exit("c", "Quay"), exit("d", ""), exit("e", "Nowhere")], places, size);
  const ys = marks.slice(0, 3).map((mark) => mark.y);
  assert.equal(new Set(ys).size, 3, `three markers at three heights (${ys})`);
  assert.ok(marks.slice(0, 3).every((mark) => mark.x === marks[0].x));
  assert.equal(marks[3].from, null);
  assert.equal(marks[3].x, size.width - 0.5);
  assert.notEqual(marks[3].y, marks[4].y, "two loose ways are not stacked on one spot");
  assert.equal(exitAt(marks, { x: marks[1].x + 0.3, y: marks[1].y }, 1)?.id, "b");
  assert.equal(exitAt(marks, { x: 2, y: 2 }, 1), null);
});

test("the party's first realm is remembered, and a different one is an arrival", () => {
  let state = realmArrival(undefined, undefined);
  assert.deepEqual(state, { remembered: undefined, arrived: null }, "no place yet: nothing");
  state = realmArrival(state.remembered, "");
  assert.deepEqual(state, { remembered: "", arrived: null }, "the table opened at home: no card");
  state = realmArrival(state.remembered, "");
  assert.equal(state.arrived, null, "a walk inside the realm: no card");
  state = realmArrival(state.remembered, undefined);
  assert.deepEqual(state, { remembered: "", arrived: null }, "between places: still home");
  state = realmArrival(state.remembered, "r_east");
  assert.deepEqual(state, { remembered: "r_east", arrived: "r_east" }, "landed in the Ashlands");
  state = realmArrival(state.remembered, "");
  assert.equal(state.arrived, "", "and home again is an arrival too");
});

test("the area list groups by realm in tree order, unknown realms last", () => {
  const rows = [
    { name: "Quay", realm: "" },
    { name: "Cinder Steps", realm: "r_east" },
    { name: "Mill", realm: "" },
    { name: "Hidden Shore", realm: "r_secret" },
    { name: "Glass Spire", realm: "r_plane" },
  ];
  const groups = groupByRealm(rows, (row) => row.realm, [home, east, plane]);
  assert.deepEqual(
    groups.map((group) => [group.realmId, group.known, group.rows.map((row) => row.name)]),
    [
      ["", true, ["Quay", "Mill"]],
      ["r_east", true, ["Cinder Steps"]],
      ["r_plane", true, ["Glass Spire"]],
      ["", false, ["Hidden Shore"]],
    ],
  );
});

console.log(`realm screens: ${passed} passed`);
