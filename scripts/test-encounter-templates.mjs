// Prepared encounters: the roster shorthand, and the limits that stop a
// template being saved in a shape the engine will only refuse at the table.
import assert from "node:assert/strict";
import fs from "node:fs";

const {
  parseRoster,
  formatRoster,
  rosterSize,
  checkRoster,
  normalizeTemplateMap,
  addToRoster,
  fightNote,
  fightNoteLine,
  EMPTY_TEMPLATE_MAP,
  TEMPLATE_NOTES_MAX,
  TEMPLATE_MAX_ENEMIES,
  TEMPLATE_MAX_ROWS,
} = await import("../src/lib/dm/encounter-template-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("a roster reads counts written either way round", () => {
  assert.deepEqual(parseRoster("goblin x4"), [{ monster: "goblin", count: 4 }]);
  assert.deepEqual(parseRoster("4x goblin"), [{ monster: "goblin", count: 4 }]);
  assert.deepEqual(parseRoster("4 goblins"), [{ monster: "goblins", count: 4 }]);
  assert.deepEqual(parseRoster("hobgoblin"), [{ monster: "hobgoblin", count: 1 }]);
});

test("lines and semicolons both separate rows, and blanks are dropped", () => {
  assert.deepEqual(parseRoster("goblin x2\n\nwolf; bear"), [
    { monster: "goblin", count: 2 },
    { monster: "wolf", count: 1 },
    { monster: "bear", count: 1 },
  ]);
});

test("an already-parsed roster passes through", () => {
  assert.deepEqual(parseRoster([{ monster: "wolf", count: 3 }]), [
    { monster: "wolf", count: 3 },
  ]);
  // A count that is not a number is one creature, not zero or NaN.
  assert.deepEqual(parseRoster([{ monster: "wolf", count: "many" }]), [
    { monster: "wolf", count: 1 },
  ]);
});

test("anything that is not text or rows is an empty roster", () => {
  assert.deepEqual(parseRoster(null), []);
  assert.deepEqual(parseRoster(42), []);
  assert.deepEqual(parseRoster(""), []);
});

test("formatting round-trips what a DM typed", () => {
  const rows = parseRoster("goblin x4\nhobgoblin");
  assert.equal(formatRoster(rows), "goblin x4\nhobgoblin");
  assert.deepEqual(parseRoster(formatRoster(rows)), rows);
});

test("rosterSize counts creatures, not lines", () => {
  assert.equal(rosterSize(parseRoster("goblin x4\nhobgoblin")), 5);
});

test("an empty roster is refused with a sentence", () => {
  const outcome = checkRoster([]);
  assert.ok("error" in outcome);
  assert.match(outcome.error, /at least one monster/i);
});

test("a roster over the engine's combatant cap is refused", () => {
  const outcome = checkRoster(parseRoster(`goblin x${TEMPLATE_MAX_ENEMIES + 1}`));
  assert.ok("error" in outcome);
  assert.match(outcome.error, new RegExp(`${TEMPLATE_MAX_ENEMIES} or fewer`));
});

test("a ninth roster line is refused with the count, never dropped", () => {
  const lines = ["goblin", "kobold", "bandit", "cultist", "wolf", "skeleton", "zombie", "orc", "gnoll"].join("\n");
  const outcome = checkRoster(parseRoster(lines));
  assert.ok("error" in outcome, "nine lines saved as eight");
  assert.match(outcome.error, /That is 9 creatures/);
});

test("the encounter form holds Battlefield and Notes to what the save takes", () => {
  const form = fs.readFileSync(new URL("../src/app/workshop/encounters/EncounterForm.tsx", import.meta.url), "utf8");
  assert.match(form, /maxLength=\{TEMPLATE_HINT_MAX\}/, "Battlefield has no length cap");
  assert.match(form, /maxLength=\{TEMPLATE_NOTES_MAX\}/, "Notes have no length cap");
});

test("a roster at the cap is allowed", () => {
  const outcome = checkRoster(parseRoster(`goblin x${TEMPLATE_MAX_ENEMIES}`));
  assert.ok(!("error" in outcome));
  assert.equal(rosterSize(outcome.rows), TEMPLATE_MAX_ENEMIES);
});

test("map settings default to nothing rather than to a guess", () => {
  assert.deepEqual(normalizeTemplateMap(undefined, { themes: ["cave"], ambients: ["dim"], scenes: ["crypt"] }), {
    ...EMPTY_TEMPLATE_MAP,
  });
});

test("map settings keep known values and drop unknown ones", () => {
  const allowed = { themes: ["cave", "field"], ambients: ["bright", "dim", "dark"], scenes: ["crypt", "forest"] };
  const kept = normalizeTemplateMap(
    { scene: "forest", seed: 7, theme: "cave", ambient: "dark", width: 20, height: 15 },
    allowed,
  );
  assert.deepEqual(kept, {
    mapId: null,
    scene: "forest",
    seed: 7,
    theme: "cave",
    ambient: "dark",
    width: 20,
    height: 15,
  });
  const dropped = normalizeTemplateMap({ scene: "moon", theme: "moon", ambient: "greenish" }, allowed);
  assert.equal(dropped.scene, null);
  assert.equal(dropped.theme, null);
  assert.equal(dropped.ambient, null);
});

test("a linked prepared map survives normalization and the DB read spread", () => {
  const allowed = { themes: [], ambients: [], scenes: [] };
  const normalized = normalizeTemplateMap({ mapId: "  map-1  " }, allowed);
  assert.equal(normalized.mapId, "map-1");
  // Old rows stored before the field existed read null through the spread
  // src/lib/db/encounter-templates.ts applies.
  assert.equal({ ...EMPTY_TEMPLATE_MAP, ...JSON.parse("{}") }.mapId, null);
  // And a stored mapId round-trips through the same read shape.
  assert.equal({ ...EMPTY_TEMPLATE_MAP, ...normalized }.mapId, "map-1");
});

test("a mapId that is not a usable string reads as no link", () => {
  const allowed = { themes: [], ambients: [], scenes: [] };
  assert.equal(normalizeTemplateMap({ mapId: "   " }, allowed).mapId, null);
  assert.equal(normalizeTemplateMap({ mapId: 7 }, allowed).mapId, null);
  assert.equal(normalizeTemplateMap({ mapId: null }, allowed).mapId, null);
  // Ids are uuids; anything longer is clipped rather than trusted.
  assert.equal(normalizeTemplateMap({ mapId: "x".repeat(80) }, allowed).mapId.length, 64);
});

test("a seed outside the range is clamped rather than refused", () => {
  const allowed = { themes: [], ambients: [], scenes: [] };
  assert.equal(normalizeTemplateMap({ seed: -5 }, allowed).seed, 0);
  assert.equal(normalizeTemplateMap({ seed: "not a seed" }, allowed).seed, null);
});

// ---- picking a monster instead of typing one ----

test("picking a monster appends it to the roster", () => {
  assert.deepEqual(addToRoster([], "Goblin"), [{ monster: "Goblin", count: 1 }]);
  assert.deepEqual(addToRoster([{ monster: "Goblin", count: 1 }], "Wolf"), [
    { monster: "Goblin", count: 1 },
    { monster: "Wolf", count: 1 },
  ]);
});

test("picking the same monster twice counts it, whatever the case", () => {
  assert.deepEqual(addToRoster([{ monster: "Goblin", count: 1 }], "goblin"), [
    { monster: "Goblin", count: 2 },
  ]);
  assert.deepEqual(addToRoster([{ monster: "goblin", count: 4 }], " Goblin "), [
    { monster: "goblin", count: 5 },
  ]);
});

test("a pick round-trips through the shorthand the box shows", () => {
  const picked = formatRoster(addToRoster(parseRoster("goblin x4\nhobgoblin"), "goblin"));
  assert.equal(picked, "goblin x5\nhobgoblin");
  assert.equal(formatRoster(addToRoster(parseRoster(picked), "wolf")), "goblin x5\nhobgoblin\nwolf");
});

test("picking cannot push the roster past the row limit or an empty name in", () => {
  const full = Array.from({ length: TEMPLATE_MAX_ROWS }, (_, index) => ({
    monster: `Thing ${index}`,
    count: 1,
  }));
  assert.deepEqual(addToRoster(full, "Goblin"), full);
  // A row already there still counts up, because that adds no row.
  assert.equal(addToRoster(full, "Thing 0")[0].count, 2);
  assert.deepEqual(addToRoster([], "   "), []);
});

// ---- the notes the storyteller is given while the fight is on (issue 1500) ----

test("a note the form could hold reaches the storyteller whole, on one line", () => {
  const note = "Skirmish from the treeline.\n\nNever close with armoured foes;\tscatter when the shaman drops.  ";
  assert.equal(fightNote(note), "Skirmish from the treeline. Never close with armoured foes; scatter when the shaman drops.");
  const full = "a".repeat(TEMPLATE_NOTES_MAX);
  assert.equal(fightNote(full), full);
  assert.equal(fightNote("   \n "), "");
});

test("a longer note, as a bundle may carry, is cut at a word and says it was cut", () => {
  const long = Array.from({ length: 300 }, (_, index) => `word${index}`).join(" ");
  const cut = fightNote(long);
  assert.ok(cut.length <= TEMPLATE_NOTES_MAX + 3, `${cut.length} characters`);
  assert.ok(cut.endsWith("..."));
  const words = cut.slice(0, -3).split(" ");
  assert.ok(long.split(" ").includes(words.at(-1)), `the last word is whole: ${words.at(-1)}`);
  // One unbroken run has no word to cut at, and is still held to the length.
  assert.equal(fightNote("x".repeat(TEMPLATE_NOTES_MAX + 50)), `${"x".repeat(TEMPLATE_NOTES_MAX)}...`);
});

test("the line says the note is the table's prep, and not to be read out", () => {
  assert.match(fightNoteLine("They want the toll."), /secret[^:]*: play the enemies by it, and never read it out\): They want the toll\.$/);
});

console.log(`encounter-templates: ${passed} tests passed`);
