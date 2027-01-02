// Who rules a place (the factions design, step 2; src/lib/world/ruler-logic.ts):
// a place's own "ruled by" tie, then the bigger places it is part of, then
// the kingdom painted under it; only a true link is a tie; and the three
// reasons a companion who respects the law will not go to a ruler. Pure: no
// database, no table.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { rulerTies, rulerOf, lawRefusal, isRulerTie } = await import("../src/lib/world/ruler-logic.ts");
const kingdoms = await import("../src/lib/overworld/kingdoms.ts");
const model = await import("../src/lib/worldforge/model.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const link = (from, label, to, veracity = "known") => ({ from, to, label, veracity });
const place = (id) => `location:${id}`;
const faction = (id) => `faction:${id}`;
// Marrowgate is part of Vessen; the Docks are part of Marrowgate.
const PARENTS = { docks: "marrowgate", marrowgate: "vessen" };
const ask = (placeId, links, more = {}) =>
  rulerOf({ placeId, parentOf: (id) => PARENTS[id], ties: rulerTies(links), canRule: () => true, kingdom: null, ...more });

test("A place with no tie anywhere above it and no kingdom under it has no ruler.", () => {
  assert.equal(ask("docks", []), null);
  assert.equal(ask("docks", [link(place("docks"), "located in", place("marrowgate")), link("npc:a", "ruled by", faction("crown"))]), null);
});

test("\"Ruled by\" from the place and \"rules\" from the faction say the same thing.", () => {
  const own = ask("vessen", [link(place("vessen"), "ruled by", faction("crown"))]);
  assert.deepEqual(own, { factionId: "crown", from: "place", placeId: "vessen", kingdom: "", open: true });
  assert.deepEqual(ask("vessen", [link(faction("crown"), "rules", place("vessen"))]), own);
  assert.deepEqual(ask("vessen", [link(place("vessen"), "Ruled By", faction("crown"))]), own, "a word typed with capitals is the same word");
});

test("A land's ruler reaches the places inside it, and a nearer place that names its own wins.", () => {
  const links = [link(place("vessen"), "ruled by", faction("crown"))];
  assert.deepEqual(ask("docks", links), { factionId: "crown", from: "above", placeId: "vessen", kingdom: "", open: true });
  const free = [...links, link(place("marrowgate"), "ruled by", faction("council"))];
  assert.equal(ask("docks", free).factionId, "council");
  assert.equal(ask("marrowgate", free).from, "place");
  assert.equal(ask("vessen", free).factionId, "crown", "the land above keeps its own");
});

test("Only a true link is a tie: a false belief rules nothing, a hidden truth does.", () => {
  assert.equal(ask("vessen", [link(place("vessen"), "ruled by", faction("crown"), "believed")]), null);
  const secret = ask("vessen", [link(place("vessen"), "ruled by", faction("hand"), "hidden")]);
  assert.equal(secret.factionId, "hand");
  assert.equal(secret.open, false);
});

test("A place that names two rulers answers to the open one before a hidden one, then the first written.", () => {
  const two = [link(place("vessen"), "ruled by", faction("hand"), "hidden"), link(place("vessen"), "ruled by", faction("crown")), link(place("vessen"), "ruled by", faction("league"))];
  assert.equal(ask("vessen", two).factionId, "crown");
  assert.deepEqual(rulerTies(two).get("vessen").map((tie) => tie.factionId), ["crown", "league", "hand"]);
});

test("A link from or to another shelf is no ruler tie.", () => {
  assert.equal(ask("vessen", [link(place("vessen"), "ruled by", "npc:king"), link("lore:x", "rules", place("vessen")), link(place("vessen"), "ruled by", place("marrowgate"))]), null);
});

test("The World editor's note knows a ruler tie by its word and its two ends.", () => {
  assert.equal(isRulerTie("Ruled by", "location", "faction"), true);
  assert.equal(isRulerTie("rules", "faction", "location"), true);
  assert.equal(isRulerTie("rules", "npc", "location"), false);
  assert.equal(isRulerTie("ruled by", "faction", "location"), false);
  assert.equal(isRulerTie("serves", "location", "faction"), false);
});

test("The old free-text field keeps its id and its text and gives up the label: \"Ruled by\" is the tie the game reads.", () => {
  const { readDoc, defaultTypes, emptyDoc, RULE_FIELD_ID, RULE_FIELD_NAME } = model;
  const fieldOf = (doc, typeId = "t_location") => doc.types.find((type) => type.id === typeId).fields.find((def) => def.id === RULE_FIELD_ID);
  assert.equal(RULE_FIELD_NAME, "How it is ruled");
  assert.equal(defaultTypes().find((type) => type.id === "t_location").fields.find((def) => def.id === RULE_FIELD_ID).name, RULE_FIELD_NAME, "a new world");
  // A world kept before the change: the label as it was stored.
  const before = JSON.parse(JSON.stringify(emptyDoc()));
  fieldOf(before).name = "Ruled by";
  before.entries = { "location:v": { typeId: "t_location", fields: { [RULE_FIELD_ID]: "A council of five" } } };
  const read = readDoc(before);
  assert.equal(fieldOf(read).name, RULE_FIELD_NAME);
  assert.equal(fieldOf(read).kind, "text");
  assert.equal(read.entries["location:v"].fields[RULE_FIELD_ID], "A council of five", "the author's words are where they were");
  assert.deepEqual(readDoc(JSON.parse(JSON.stringify(read))), read, "read twice, it is the same world");
  // A label its author chose is theirs.
  const own = JSON.parse(JSON.stringify(emptyDoc()));
  fieldOf(own).name = "Sovereign";
  assert.equal(fieldOf(readDoc(own)).name, "Sovereign");
  // The same words on another shelf's type are no business of this.
  const other = JSON.parse(JSON.stringify(emptyDoc()));
  other.types.find((type) => type.id === "t_faction").fields.push({ id: RULE_FIELD_ID, name: "Ruled by", kind: "text" });
  assert.equal(fieldOf(readDoc(other), "t_faction").name, "Ruled by");
});

test("A god, or a faction since deleted, is passed over and the walk goes on.", () => {
  const links = [link(place("marrowgate"), "ruled by", faction("god")), link(place("vessen"), "ruled by", faction("crown"))];
  assert.equal(ask("docks", links, { canRule: (id) => id !== "god" }).factionId, "crown");
  assert.equal(ask("docks", links, { canRule: () => false }), null);
});

test("The kingdom painted under a place rules it when no place above says, and a place's own ruler overrides the map.", () => {
  const vell = { name: "Vell", ruler: "crown" };
  assert.deepEqual(ask("docks", [], { kingdom: vell }), { factionId: "crown", from: "kingdom", placeId: "", kingdom: "Vell", open: true });
  assert.equal(ask("docks", [link(place("marrowgate"), "ruled by", faction("council"))], { kingdom: vell }).factionId, "council");
  assert.equal(ask("docks", [], { kingdom: { name: "Vell" } }), null, "a kingdom nobody has given a ruler");
  assert.equal(ask("docks", [], { kingdom: vell, canRule: () => false }), null);
});

test("A loop of places ends where it closes.", () => {
  const loop = { a: "b", b: "a" };
  assert.equal(rulerOf({ placeId: "a", parentOf: (id) => loop[id], ties: new Map(), canRule: () => true, kingdom: null }), null);
  assert.equal(rulerOf({ placeId: "a", parentOf: (id) => loop[id], ties: rulerTies([link(place("b"), "ruled by", faction("crown"))]), canRule: () => true, kingdom: null }).factionId, "crown");
});

// ---- the kingdom's own ruler ----

test("A kingdom keeps its ruler through a rename and a resize, loses it with a word, and a map with none stores as it always did.", () => {
  const named = kingdoms.nameKingdom(kingdoms.EMPTY_KINGDOMS, { name: "Vell" });
  assert.deepEqual(JSON.parse(JSON.stringify(named.list[0])), { id: "A", name: "Vell", color: named.list[0].color }, "no ruler field until one is set");
  const ruled = kingdoms.ruleKingdom(named, "A", "crown");
  assert.equal(ruled.list[0].ruler, "crown");
  assert.equal(kingdoms.nameKingdom(ruled, { id: "A", name: "Vell the Greater" }).list[0].ruler, "crown");
  assert.equal(kingdoms.normalizeKingdoms(JSON.parse(JSON.stringify(ruled)), 4, 4).list[0].ruler, "crown");
  assert.equal("ruler" in kingdoms.ruleKingdom(ruled, "A", "").list[0], false);
  assert.equal(kingdoms.ruleKingdom(ruled, "Z", "crown"), null);
  assert.equal("rulerName" in kingdoms.normalizeKingdoms({ list: [{ id: "A", name: "Vell", ruler: "crown", rulerName: "The Crown" }] }, 4, 4).list[0], false, "a name sent back by a screen is not stored");
});

test("Rulers move with a copy: each becomes what it is there, and one that did not come along is dropped.", () => {
  const stored = { list: [{ id: "A", name: "Vell", color: "#e0564f", ruler: "crown" }, { id: "B", name: "Dorn", color: "#f0b429", ruler: "gone" }, { id: "C", name: "Wilds", color: "#a873e8" }], grid: "" };
  const moved = kingdoms.moveKingdomRulers(stored, (ruler) => (ruler === "crown" ? "crown-2" : null));
  assert.deepEqual(moved.list.map((kingdom) => kingdom.ruler), ["crown-2", undefined, undefined]);
  assert.equal("ruler" in moved.list[1], false);
  assert.equal(kingdoms.moveKingdomRulers(null, () => "x"), null);
});

test("A map read in again keeps the ruler of each kingdom that comes back under its name; an unnamed one's number is no name.", () => {
  const before = { list: [{ id: "A", name: "Vell", color: "#e0564f", ruler: "crown" }, { id: "B", name: "Kingdom 1", color: "#f0b429", ruler: "league" }, { id: "C", name: "Dorn", color: "#a873e8" }], grid: "" };
  const read = { list: [{ id: "A", name: "Dorn", color: "#111111" }, { id: "B", name: "vell", color: "#222222" }, { id: "C", name: "Kingdom 1", color: "#333333" }], grid: "AB" };
  const carried = kingdoms.carryRulers(before, read);
  assert.deepEqual(carried.list.map((kingdom) => [kingdom.id, kingdom.name, kingdom.ruler]), [["A", "Dorn", undefined], ["B", "vell", "crown"], ["C", "Kingdom 1", undefined]]);
  assert.equal(carried.grid, "AB");
  assert.equal(kingdoms.carryRulers({ list: [before.list[2]], grid: "" }, read), read, "a map nobody rules reads in as it did");
});

// ---- the local ruler is the law ----

const held = (value, strength = "cares") => ({ value, strength, faction: "" });
const crown = (more = {}) => ({ id: "crown", power: 3, honours: [], ...more });

test("A companion goes to a ruler that is no enemy and honours nothing it cannot stand.", () => {
  assert.equal(lawRefusal(crown(), { values: [held("respects_law")], enemies: [] }), null);
  assert.equal(lawRefusal(crown({ honours: ["upheld_law", "mercy"] }), { values: [held("respects_law"), held("protects_innocent")], enemies: ["hand"] }), null);
});

test("It will not go to a ruler who is its own faction's enemy.", () => {
  assert.equal(lawRefusal(crown(), { values: [held("respects_law")], enemies: ["crown"] }), "enemy");
});

test("It will not go to a ruler who honours what it cannot stand.", () => {
  // Slaving breaks hates_tyranny, protects_innocent and respects_law.
  assert.equal(lawRefusal(crown({ honours: ["slaving"] }), { values: [held("hates_tyranny")], enemies: [] }), "values");
  assert.equal(lawRefusal(crown({ honours: ["cruelty"] }), { values: [held("respects_law"), held("protects_innocent", "red_line")], enemies: [] }), "values");
  // Cruelty breaks nothing a ruthless companion holds.
  assert.equal(lawRefusal(crown({ honours: ["cruelty"] }), { values: [held("respects_law"), held("ruthless")], enemies: [] }), null);
});

test("A fallen ruler rules on paper and takes no report.", () => {
  assert.equal(lawRefusal(crown({ power: 0 }), { values: [held("respects_law")], enemies: [] }), "fallen");
});

console.log(`test-ruler: ${passed} passed`);
