// Lore activation keys (src/lib/dm/lore-keys-logic.ts): an entry the recent
// turns name by its title or one of its other names rides the turn, a person,
// place or faction named pulls in the lore linked to it one level deep and
// no further, and when the block runs out of room the author's priority
// decides what is held back first. Pure: no database, no embedder, no model.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { activateLore, keysOfTitle, normalizeLoreAliases, normalizeLorePriority, orderPinned, planLorePicks, priorityFromColumn, priorityToColumn, KEYED_MAX, LINKED_MAX } = await import(
  "../src/lib/dm/lore-keys-logic.ts"
);
const { renderLoreBlock, LORE_EXCERPT_STEPS } = await import("../src/lib/dm/world-lore-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const keyed = (id, title, extra = {}) => ({ id, title, aliases: [], pinned: false, priority: "normal", body: "", ...extra });
const text = (newest, extra = {}) => ({ newest, scene: "", recent: "", ...extra });

test("A title is a key, and so is the title without its opening article", () => {
  assert.deepEqual(keysOfTitle("The Ashen Guild"), ["The Ashen Guild", "ashen guild"]);
  assert.deepEqual(keysOfTitle("Harrowgate"), ["Harrowgate"]);
  const found = activateLore({ entries: [keyed("g", "The Ashen Guild")], text: text("We ask about an Ashen Guild agent.") });
  assert.deepEqual(found.keyed.map((entry) => entry.id), ["g"]);
  assert.match(found.keyed[0].key, /ashen guild/i);
});

test("An alias the author added activates its entry; the title alone never matched the players' word for it", () => {
  const entries = [keyed("g", "The Ashen Guild", { aliases: ["the Masks"] })];
  const withAlias = activateLore({ entries, text: text("Who are the Masks working for?") });
  assert.deepEqual(withAlias.keyed.map((entry) => [entry.id, entry.key, entry.place]), [["g", "the Masks", "newest"]]);
  const without = activateLore({ entries: [keyed("g", "The Ashen Guild")], text: text("Who are the Masks working for?") });
  assert.deepEqual(without.keyed, [], "without the alias nothing names the guild");
});

test("A one-word title counts only when written as a name, so 'magic' in passing does not bring the Magic entry", () => {
  const entries = [keyed("m", "Magic"), keyed("h", "Harrowgate")];
  assert.deepEqual(activateLore({ entries, text: text("I cast a little magic on the lock.") }).keyed.map((entry) => entry.id), []);
  assert.deepEqual(activateLore({ entries, text: text("What does Magic cost here?") }).keyed.map((entry) => entry.id), ["m"]);
  assert.deepEqual(activateLore({ entries, text: text("we ride for harrowgate") }).keyed.map((entry) => entry.id), [], "a name written in lower case reads as a word");
  // An alias the author wrote counts however it is written: they chose it as a name.
  const alias = activateLore({ entries: [keyed("m", "Magic", { aliases: ["weave"] })], text: text("the weave frays") });
  assert.deepEqual(alias.keyed.map((entry) => entry.id), ["m"]);
});

test("Keys are whole words: 'Rest' does not fire on 'arrest'", () => {
  const found = activateLore({ entries: [keyed("r", "The Long Rest", { aliases: ["Rest"] })], text: text("They arrest the smuggler.") });
  assert.deepEqual(found.keyed, []);
});

test("The newest message comes before the scene, and the scene before older turns", () => {
  const entries = [keyed("a", "Old Mill"), keyed("b", "Salt Road"), keyed("c", "Iron Bridge")];
  const found = activateLore({ entries, text: { newest: "We cross the Iron Bridge.", scene: "Salt Road, dusk", recent: "Earlier: the Old Mill burned." } });
  assert.deepEqual(found.keyed.map((entry) => [entry.id, entry.place]), [["c", "newest"], ["b", "scene"], ["a", "recent"]]);
});

test("A pinned entry rides every turn already and is not counted as named", () => {
  const found = activateLore({ entries: [keyed("p", "The Crown", { pinned: true })], text: text("The Crown is missing!") });
  assert.deepEqual(found.keyed, []);
});

test("A WorldForge person named pulls in the lore linked to them, one level deep and no further", () => {
  const entries = [keyed("guild", "The Ashen Guild"), keyed("founder", "The First Ash"), keyed("other", "Weather")];
  const found = activateLore({
    entries,
    others: [{ ref: "npc:marla", name: "Marla Venn", aliases: ["the fence"] }],
    links: [
      { from: "npc:marla", to: "lore:guild" },
      // The guild links on to its founder: two levels from Marla.
      { from: "lore:guild", to: "lore:founder" },
    ],
    text: text("I talk to the fence about the shipment."),
  });
  assert.deepEqual(found.keyed, []);
  assert.deepEqual(found.linked, [{ id: "guild", from: "Marla Venn" }], "only the guild, pulled by Marla; the founder is a second level");
});

test("A named entry pulls in the entries its own text links to, and what it pulls in pulls in nothing more", () => {
  const entries = [
    keyed("gate", "The Sunken Gate", { body: "Built by [[The Drowned King]]." }),
    keyed("king", "The Drowned King", { body: "He sleeps under [[The Black Water]]." }),
    keyed("water", "The Black Water"),
  ];
  const found = activateLore({ entries, text: text("We search the Sunken Gate.") });
  assert.deepEqual(found.keyed.map((entry) => entry.id), ["gate"]);
  assert.deepEqual(found.linked, [{ id: "king", from: "The Sunken Gate" }]);
});

test("Links go both ways: lore linked TO the named entry is pulled in too", () => {
  const found = activateLore({
    entries: [keyed("legend", "The Pale Rider")],
    others: [{ ref: "location:keep", name: "Greyhold Keep", aliases: [] }],
    links: [{ from: "lore:legend", to: "location:keep" }],
    text: text("Greyhold Keep looms ahead."),
  });
  assert.deepEqual(found.linked, [{ id: "legend", from: "Greyhold Keep" }]);
});

test("The caps hold: a turn naming twenty things keeps eight named and four linked, and says what it left", () => {
  const entries = Array.from({ length: 20 }, (_, index) => keyed(`e${index}`, `Place Number ${index}`));
  const said = entries.map((entry) => entry.title).join(", ");
  const found = activateLore({ entries, text: text(said) });
  assert.equal(found.keyed.length, KEYED_MAX);
  assert.equal(found.capped.length, 20 - KEYED_MAX);
  assert.match(found.capped[0].reason, /over the cap of 8 named entries/);
  const linkedEntries = Array.from({ length: 6 }, (_, index) => keyed(`l${index}`, `Lore ${index}`));
  const linked = activateLore({
    entries: linkedEntries,
    others: [{ ref: "npc:a", name: "Aldric", aliases: [] }],
    links: linkedEntries.map((entry) => ({ from: "npc:a", to: `lore:${entry.id}` })),
    text: text("Aldric speaks."),
  });
  assert.equal(linked.linked.length, LINKED_MAX);
  assert.equal(linked.capped.length, 6 - LINKED_MAX);
});

test("The turn's order: named, then close matches, then linked; then by priority, keep before normal before spare", () => {
  const priority = { a: "spare", b: "normal", c: "keep", d: "normal", e: "normal" };
  const picks = planLorePicks({
    activation: { keyed: [{ id: "a", key: "A", place: "newest" }, { id: "b", key: "B", place: "newest" }], linked: [{ id: "c", from: "Marla" }], capped: [] },
    matched: [{ id: "d", reason: "words match" }, { id: "b", reason: "words match" }],
    priorityOf: (id) => priority[id] ?? "normal",
  });
  assert.deepEqual(picks.map((pick) => pick.id), ["c", "b", "d", "a"]);
  assert.match(picks.find((pick) => pick.id === "b").reason, /named: "B".*; words match/, "a named entry that also matched says both");
  assert.equal(picks.find((pick) => pick.id === "c").reason, "linked from Marla");
});

test("Pinned entries are laid out by priority too", () => {
  const order = orderPinned([{ id: "x", priority: "spare" }, { id: "y" }, { id: "z", priority: "keep" }]);
  assert.deepEqual(order.map((entry) => entry.id), ["z", "y", "x"]);
});

const entry = (id, title, body, extra = {}) => ({
  id,
  campaignId: "c",
  category: "history",
  title,
  body,
  tags: [],
  pinned: false,
  visibility: "party",
  imagePath: "",
  audience: null,
  attachmentPath: "",
  style: "plain",
  createdAt: "",
  updatedAt: "",
  ...extra,
});

test("When the budget runs short the lowest priority is held back first, and the trace says it was for room", () => {
  const long = "x".repeat(400);
  const keep = entry("k", "Keep Me", long, { priority: "keep" });
  const normal = entry("n", "Normal One", long);
  const spare = entry("s", "Spare One", long, { priority: "spare" });
  const priorityOf = (id) => ({ k: "keep", n: "normal", s: "spare" })[id];
  const picks = planLorePicks({
    activation: { keyed: [{ id: "s", key: "Spare One", place: "newest" }], linked: [], capped: [] },
    matched: [{ id: "n", reason: "words match" }, { id: "k", reason: "words match" }],
    priorityOf,
  });
  const byId = { k: keep, n: normal, s: spare };
  // Room for all three at the shortest excerpt, less a few characters: two
  // fit with the closing line that names the third, three do not.
  const smallest = LORE_EXCERPT_STEPS[LORE_EXCERPT_STEPS.length - 1];
  const lineOf = (row) => `- [history] ${row.title}: `.length + smallest + 1;
  const budget = lineOf(keep) + lineOf(normal) + lineOf(spare) - 5;
  const { text: block, trace } = renderLoreBlock({ pinned: [], picked: picks.map((pick) => ({ entry: byId[pick.id], reason: pick.reason })), budget });
  const included = trace.picks.filter((pick) => pick.included).map((pick) => pick.id);
  assert.deepEqual(included, ["k", "n"], `${JSON.stringify(trace.picks)}`);
  const held = trace.picks.find((pick) => pick.id === "s");
  assert.equal(held.included, false);
  assert.equal(held.overBudget, true);
  assert.equal(held.priority, "spare");
  assert.equal(trace.picks.find((pick) => pick.id === "k").priority, "keep");
  assert.match(block, /Spare One/, "the held entry is still named in the closing line");
  assert.ok(trace.chars <= budget);
});

test("Priority and aliases are read safely from what a request or a row holds", () => {
  assert.equal(normalizeLorePriority("keep"), "keep");
  assert.equal(normalizeLorePriority("urgent"), "normal");
  assert.equal(priorityFromColumn(1), "keep");
  assert.equal(priorityFromColumn(-1), "spare");
  assert.equal(priorityFromColumn(null), "normal");
  assert.equal(priorityToColumn("spare"), -1);
  assert.deepEqual(normalizeLoreAliases([" the Masks ", "THE MASKS", "", 4, "Ash"]), ["the Masks", "Ash"]);
  assert.equal(normalizeLoreAliases(Array.from({ length: 20 }, (_, index) => `name ${index}`)).length, 8);
});

console.log(`\n${passed} tests passed`);
