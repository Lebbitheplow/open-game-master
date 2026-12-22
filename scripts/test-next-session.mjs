// The Next session sheet's choices (src/lib/story/next-session-logic.ts):
// what makes a strong start, which secrets and clues are open, who is
// likely to turn up, which treasure is still out there, and what is left
// hanging. Every rule is one a GM can read, so each is asserted here.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { likelyNpcsOf, nextSessionOf, openSecretsOf, preparedEncountersOf, strongStartOf, threadsOf, unfoundTreasureOf } = await import(
  "../src/lib/story/next-session-logic.ts"
);

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

function input(overrides = {}) {
  return {
    scene: "The ferry landing at dusk",
    activeBeat: null,
    pendingBeats: [],
    events: [],
    clocks: [],
    revelations: [],
    clues: [],
    quests: [],
    npcs: [],
    recentText: "",
    encounters: [],
    treasure: [],
    carried: [],
    ...overrides,
  };
}

test("a filled clock is the strongest start, then the beat the story is on, then a waiting moment, then the scene", () => {
  const clock = { id: "k", name: "The cult's ritual", segments: 4, filled: 4, fills: "the dead walk.", attachKind: "threat", attachName: "" };
  const beat = { index: 3, text: "The reeve flees upriver", npcs: [] };
  const event = { id: "ev2", name: "Fog on the river", trigger: "when they cross", status: "pending" };
  assert.equal(strongStartOf(input({ clocks: [clock], activeBeat: beat, events: [event] })).source.kind, "clock");
  assert.match(strongStartOf(input({ clocks: [clock] })).text, /the dead walk/);
  assert.equal(strongStartOf(input({ clocks: [{ ...clock, filled: 2 }], activeBeat: beat, events: [event] })).source.kind, "beat");
  assert.equal(strongStartOf(input({ events: [event] })).source.id, "ev2");
  assert.equal(strongStartOf(input({ events: [{ ...event, status: "fired" }] })).source.kind, "scene");
  assert.equal(strongStartOf(input({ scene: " " })), null);
});

test("open secrets carry only the clues still to give; a learned secret is gone; one with none left says so by being empty", () => {
  const secrets = openSecretsOf(
    input({
      revelations: [
        { id: "a", title: "The reeve is the cultist", learned: false },
        { id: "b", title: "The mill sits on a barrow", learned: true },
        { id: "c", title: "The heir lives", learned: false },
      ],
      clues: [
        { id: "1", revelationId: "a", text: "A torn ledger page", with: "Reeve Aldous", delivered: false },
        { id: "2", revelationId: "a", text: "Mud on his boots", with: "", delivered: true },
        { id: "3", revelationId: "b", text: "Bones under the wheel", with: "", delivered: false },
      ],
    }),
  );
  assert.deepEqual(secrets.map((secret) => [secret.id, secret.clues.map((line) => line.text)]), [["a", ["A torn ledger page"]], ["c", []]]);
  assert.equal(secrets[0].clues[0].detail, "Found with Reeve Aldous");
  assert.deepEqual(secrets[0].clues[0].source, { kind: "secret", id: "a" });
});

test("likely people: named by the story ahead first, then by an open quest, then seen lately; archived and unmentioned left out", () => {
  const npcs = [
    { id: "1", name: "Mira", trait: "the ferrywoman", lastSeen: "2026-12-01", archived: false },
    { id: "2", name: "Aldous", trait: "", lastSeen: "2026-12-10", archived: false },
    { id: "3", name: "Tobin", trait: "", lastSeen: "2026-12-12", archived: false },
    { id: "4", name: "Old Wen", trait: "", lastSeen: "2026-12-12", archived: true },
    { id: "5", name: "Nobody", trait: "", lastSeen: "2026-12-12", archived: false },
  ];
  const lines = likelyNpcsOf(
    input({
      npcs,
      activeBeat: { index: 1, text: "x", npcs: ["Tobin"] },
      quests: [{ id: "q", title: "Ask Aldous about the tithe", status: "active", objectives: [] }],
      recentText: "Mira poled the ferry while Old Wen watched.",
    }),
  );
  assert.deepEqual(lines.map((line) => line.source.id), ["3", "2", "1"]);
  assert.equal(lines[2].text, "Mira, the ferrywoman");
  assert.equal(lines[0].detail, "The story ahead names them.");
});

test("a name inside another word does not count as a mention", () => {
  const lines = likelyNpcsOf(input({ npcs: [{ id: "1", name: "Ann", trait: "", lastSeen: "", archived: false }], recentText: "The annals of the town." }));
  assert.deepEqual(lines, []);
});

test("prepared fights put the cued one first and say when no foes are picked", () => {
  const lines = preparedEncountersOf(input({ encounters: [{ id: "a", name: "Weir ambush", roster: "", cued: false }, { id: "b", name: "Cult rite", roster: "3 cultist", cued: true }] }));
  assert.deepEqual(lines.map((line) => line.source.id), ["b", "a"]);
  assert.match(lines[0].detail, /Cued/);
  assert.match(lines[1].detail, /No foes picked yet/);
});

test("treasure the party carries is found; the rest is listed once", () => {
  const lines = unfoundTreasureOf(
    input({
      treasure: [
        { id: "1", name: "Moonsilver Key", where: "A clue is found with it" },
        { id: "2", name: "moonsilver key", where: "" },
        { id: "3", name: "Ring of the Reeve", where: "" },
      ],
      carried: ["Ring of the Reeve", "Rope"],
    }),
  );
  assert.deepEqual(lines.map((line) => line.text), ["Moonsilver Key"]);
});

test("loose threads: clocks at least half full (fullest first), open quests with what they still need, waiting moments", () => {
  const lines = threadsOf(
    input({
      clocks: [
        { id: "low", name: "Low", segments: 8, filled: 2, fills: "x", attachKind: "threat", attachName: "" },
        { id: "half", name: "Half", segments: 4, filled: 2, fills: "y", attachKind: "faction", attachName: "The Reed Court" },
        { id: "full", name: "Full", segments: 6, filled: 6, fills: "z", attachKind: "threat", attachName: "" },
      ],
      quests: [
        { id: "q1", title: "Find the daughter", status: "active", objectives: [{ text: "Ask at the mill", done: true }, { text: "Search the weir", done: false }] },
        { id: "q2", title: "Done already", status: "done", objectives: [] },
      ],
      events: [{ id: "ev1", name: "Fog", trigger: "on the river", status: "pending" }],
    }),
  );
  assert.deepEqual(lines.map((line) => line.id), ["thread:clock:full", "thread:clock:half", "thread:quest:q1", "thread:event:ev1"]);
  assert.match(lines[1].detail, /2 to go, for The Reed Court/);
  assert.equal(lines[2].detail, "Still to do: Search the weir");
});

test("an empty campaign still gives a sheet, with every section empty but the start", () => {
  const sheet = nextSessionOf(input());
  assert.equal(sheet.strongStart.source.kind, "scene");
  for (const key of ["secrets", "npcs", "encounters", "treasure", "threads"]) assert.deepEqual(sheet[key], [], key);
});

console.log(`next session: ${passed} passed`);
