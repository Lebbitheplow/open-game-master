// A group's reach, the starter types, and the shorter word the storyteller
// gets on groups the scene does not touch (the factions design, step 4;
// ruled in the dev chat, 2026-12-29: "Size becomes Reach", "types as
// presets", "the AI gets full details only for the groups that matter in
// the scene"). Pure: no database.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { FACTION_REACHES, normalizeReach, powerWords, reachLabel, reachOrder, renderFactionsForPrompt } = await import("../src/lib/dm/faction-logic.ts");
const { groupShelf, groupTree } = await import("../src/lib/worldforge/group-ties.ts");
const { readDoc } = await import("../src/lib/worldforge/model.ts");
const { FACTION_PRESETS, typeFromPreset } = await import("../src/lib/worldforge/type-presets.ts");
const { factionBodySchema } = await import("../src/lib/schemas/faction.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const faction = (id, name, extra = {}) => ({
  id,
  campaignId: "c",
  name,
  blurb: `${name} keeps to its own business and has done so for a long time.`,
  goal: `See ${name} outlast its rivals.`,
  attitude: "neutral",
  power: 3,
  tags: [],
  portraitPath: "",
  realmIds: [],
  kind: "faction",
  ranks: [],
  values: { honours: [], abhors: [] },
  hidden: false,
  reach: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});
const en = (key) => key;
const linesOf = (block) => block.split("\n").filter((line) => line.startsWith("- "));

test("reach is one of five answers or nothing, and nothing is the answer nobody gave", () => {
  assert.deepEqual([...FACTION_REACHES], ["local", "city", "region", "nation", "world"]);
  for (const reach of FACTION_REACHES) assert.equal(normalizeReach(reach), reach);
  for (const raw of [undefined, null, "", "empire", "City", 3, {}]) assert.equal(normalizeReach(raw), "");
  assert.deepEqual(FACTION_REACHES.map((reach) => reachLabel(en, reach)), ["A street or village", "A city", "A region", "A nation", "Many nations"]);
  assert.equal(reachLabel(en, ""), "", "an unset reach has no word");
});

test("the widest reach sorts first and a group nobody sized sorts last", () => {
  const order = ["", "city", "world", "local", "nation", "region"].sort((a, b) => reachOrder(a) - reachOrder(b));
  assert.deepEqual(order, ["world", "nation", "region", "city", "local", ""]);
});

test("the faction routes take a reach, take it back with an empty answer, and refuse a word of their own", () => {
  assert.equal(factionBodySchema.safeParse({ name: "The Crown", reach: "nation" }).success, true);
  assert.equal(factionBodySchema.safeParse({ name: "The Crown", reach: "" }).success, true);
  assert.equal(factionBodySchema.safeParse({ name: "The Crown" }).success, true);
  assert.equal(factionBodySchema.safeParse({ name: "The Crown", reach: "galaxy" }).success, false);
});

test("the storyteller is told the reach with the power, in a word or two, only where someone set it", () => {
  assert.equal(powerWords({ power: 5, reach: "local" }), "power 5/5 in a street or village");
  assert.equal(powerWords({ power: 2, reach: "world" }), "power 2/5 across many nations");
  assert.equal(powerWords({ power: 3, reach: "" }), "power 3/5", "an existing world reads as it always has");
  assert.equal(powerWords({ power: 3, reach: "city" }, " of "), "power 3 of 5 in a city", "the planning ask's wording");
  const block = renderFactionsForPrompt([faction("a", "The Gang", { power: 5, reach: "local" }), faction("b", "The Empire", { power: 2, reach: "world" }), faction("c", "The Guild")], {}, true);
  assert.match(block, /The Gang .*\| power 5\/5 in a street or village$/m);
  assert.match(block, /The Empire .*\| power 2\/5 across many nations$/m);
  assert.match(block, /The Guild .*\| power 3\/5$/m);
  const players = renderFactionsForPrompt([faction("a", "The Gang", { power: 5, reach: "local" })], {}, false);
  assert.doesNotMatch(players, /power|street/, "a player's block says nothing of size");
});

test("a caller that names no scene gets every line whole, as before this step", () => {
  const all = [faction("a", "The Gang"), faction("b", "The Guild")];
  const block = renderFactionsForPrompt(all, {}, true, { named: new Map(), settle: [] });
  for (const line of linesOf(block)) assert.match(line, /GOAL \(GM-only\)/);
});

test("a group the scene does not touch gets a short line: who it is to the party and how strong, no blurb and no goal", () => {
  const all = [faction("a", "The Gang", { reach: "local", hidden: true }), faction("b", "The Guild")];
  const block = renderFactionsForPrompt(all, { a: -2 }, true, { named: new Map(), settle: [], scene: new Set() });
  const [gang, guild] = linesOf(block);
  assert.equal(gang, "- The Gang (neutral to the party; the party is disliked to them, -2) | power 3/5 in a street or village | the party has not heard of it");
  assert.equal(guild, "- The Guild (neutral to the party, +0) | power 3/5");
  assert.doesNotMatch(block.split("\n").slice(1).join("\n"), /GOAL|keeps to its own business/);
});

test("the groups that matter keep the whole line: named lately, just settled, in the fight, behind the place, or a god someone serves", () => {
  const all = [
    faction("named", "The Named"),
    faction("member", "The Member's"),
    faction("settled", "The Settled"),
    faction("fight", "The Fighting"),
    faction("place", "The Holders"),
    faction("god", "Tide Mother", { kind: "deity" }),
    faction("idol", "Dust Father", { kind: "deity" }),
    faction("off", "The Far Away"),
  ];
  const attention = { named: new Map([["named", 1], ["member", 3]]), settle: ["settled"], scene: new Set(["fight", "place"]) };
  const gods = { favour: {}, patrons: { hero: "god" }, characters: [{ id: "hero", name: "Kara" }] };
  const block = renderFactionsForPrompt(all, {}, true, attention, gods);
  const whole = linesOf(block).filter((line) => line.includes("GOAL (GM-only)")).map((line) => line.slice(2).split(" (")[0]);
  assert.deepEqual(whole.sort(), ["The Fighting", "The Holders", "The Member's", "The Named", "The Settled", "Tide Mother"].sort());
  const short = linesOf(block).filter((line) => !line.includes("GOAL (GM-only)")).map((line) => line.slice(2).split(" (")[0]);
  assert.deepEqual(short.sort(), ["Dust Father", "The Far Away"]);
  assert.match(block, /The Member's .*named in 3 recent lines/, "the mark a named group carried is still there");
});

test("a god a character has favour with matters though it is nobody's patron", () => {
  const all = [faction("god", "Tide Mother", { kind: "deity" })];
  const gods = { favour: { hero: { god: 2 } }, patrons: {}, characters: [{ id: "hero", name: "Kara" }] };
  assert.match(renderFactionsForPrompt(all, {}, true, { named: new Map(), settle: [], scene: new Set() }, gods), /GOAL \(GM-only\)/);
});

test("a long shelf: a served god and the groups the party has standing with come before strangers, and each whole line past the first takes a stranger's place, never theirs", () => {
  const strangers = Array.from({ length: 12 }, (_, index) => faction(`s${index}`, `Stranger ${index}`));
  const all = [...strangers, faction("owed", "The Owed"), faction("feared", "The Feared"), faction("god", "Tide Mother", { kind: "deity" })];
  const gods = { favour: {}, patrons: { hero: "god" }, characters: [{ id: "hero", name: "Kara" }] };
  const block = (scene) => linesOf(renderFactionsForPrompt(all, { owed: 3, feared: -4 }, true, { named: new Map(), settle: [], scene: new Set(scene) }, gods)).map((line) => line.slice(2).split(" (")[0]);
  assert.deepEqual(block([]).slice(0, 4), ["Tide Mother", "The Feared", "The Owed", "Stranger 0"], "what stands between them is listed, however late it was written");
  assert.equal(block([]).length, 12);
  assert.equal(block(["s0", "s1", "s2"]).length, 9, "four whole lines: three strangers fewer");
  assert.equal(block(["s0", "s1", "s2", "s3", "s4"]).length, 9, "and never more than three");
  const crowded = block(strangers.slice(0, 9).map((one) => one.id));
  assert.deepEqual(crowded.slice(9), ["Tide Mother", "The Feared", "The Owed"], "nobody the party has dealt with is left out for room");
  assert.match(renderFactionsForPrompt(all, { owed: 3 }, true, { named: new Map(), settle: [], scene: new Set() }, gods), /The Owed \(neutral to the party; the party is trusted to them, \+3\)/);
});

test("the block never has more lines than before, and every short line is shorter than the whole one it replaces", () => {
  const all = Array.from({ length: 20 }, (_, index) => faction(`f${index}`, `Group ${index}`, { reach: FACTION_REACHES[index % 5] }));
  const attention = { named: new Map([["f17", 2]]), settle: [] };
  const before = renderFactionsForPrompt(all, {}, true, attention);
  const after = renderFactionsForPrompt(all, {}, true, { ...attention, scene: new Set(["f19"]) });
  assert.equal(linesOf(before).length, 12);
  assert.equal(linesOf(after).length, 11, "two whole lines and nine short");
  assert.ok(after.length < before.length);
  assert.match(linesOf(after)[0], /^- Group 19 .*GOAL/, "the scene's own group is listed, though twenty are on the shelf");
  assert.match(linesOf(after)[1], /^- Group 17 .*GOAL/);
  for (const line of linesOf(after).slice(2)) assert.doesNotMatch(line, /GOAL/);
  assert.equal(before.split("\n")[0], after.split("\n")[0], "the rule above the list is the same words");
});

test("the tree puts the widest reach first among the tops and among brothers, then the name, for the GM alone", () => {
  const refs = ["faction:a", "faction:b", "faction:c", "faction:d", "faction:e"];
  const names = { "faction:a": "Alders", "faction:b": "Birches", "faction:c": "Cedars", "faction:d": "Dogwoods", "faction:e": "Elms" };
  const ranks = { "faction:a": reachOrder(""), "faction:b": reachOrder("city"), "faction:c": reachOrder("nation"), "faction:d": reachOrder("local"), "faction:e": reachOrder("region") };
  const serves = (from, to) => ({ id: `l_${from}${to}`, from: `faction:${from}`, to: `faction:${to}`, label: "serves", veracity: "known", oneway: false, rank: "" });
  const rows = groupTree(refs, [serves("d", "c"), serves("e", "c")], (ref) => names[ref], undefined, (ref) => ranks[ref]);
  assert.deepEqual(rows.map((row) => `${row.depth}${names[row.ref]}`), ["0Cedars", "1Elms", "1Dogwoods", "0Birches", "0Alders"]);
  assert.deepEqual(groupTree(refs, [], (ref) => names[ref]).map((row) => names[row.ref]), ["Alders", "Birches", "Cedars", "Dogwoods", "Elms"], "with no rank it is by name, as step 1 left it");
  const groups = refs.map((ref) => ({ id: ref.slice(8), name: names[ref], rank: ranks[ref] }));
  assert.deepEqual(groupShelf(groups, [], true).tree.map((row) => row.id), ["c", "e", "b", "d", "a"]);
  assert.deepEqual(groupShelf(groups, [], false).tree.map((row) => row.id), ["a", "b", "c", "d", "e"], "a player's order says nothing of a size they are not told");
});

test("there are seven starters, each a Factions type with a reach and two or three fields, and none asks for a person", () => {
  assert.equal(FACTION_PRESETS.length, 7);
  assert.equal(new Set(FACTION_PRESETS.map((preset) => preset.key)).size, 7);
  assert.equal(new Set(FACTION_PRESETS.map((preset) => preset.name)).size, 7);
  for (const preset of FACTION_PRESETS) {
    assert.ok(FACTION_REACHES.includes(preset.reach), preset.name);
    assert.ok(preset.fields.length >= 2 && preset.fields.length <= 3, preset.name);
    assert.equal(new Set(preset.fields.map((field) => field.id)).size, preset.fields.length, `${preset.name}: a field id twice`);
    for (const field of preset.fields) {
      // Who leads a group is a link the world already reads ("leads", "led by").
      assert.doesNotMatch(field.name, /leader|commander|head of|captain|ruler|master|chief|founder\b/i, `${preset.name}: ${field.name}`);
      assert.match(field.id, /^f_[a-z]+$/);
    }
  }
  assert.deepEqual(Object.fromEntries(FACTION_PRESETS.map((preset) => [preset.key, preset.reach])), { government: "nation", force: "region", guild: "city", house: "region", order: "region", outlaws: "local", alliance: "nation" });
});

test("a starter fills a new type's form and survives the world's own reader; a blank type is untouched", () => {
  const blank = { id: "t_new", color: "#123456" };
  assert.equal(typeFromPreset("", blank), null);
  assert.equal(typeFromPreset("nope", blank), null);
  const house = typeFromPreset("house", blank);
  assert.deepEqual({ id: house.id, color: house.color, name: house.name, shelf: house.shelf, reach: house.reach }, { id: "t_new", color: "#123456", name: "House or family", shelf: "faction", reach: "region" });
  assert.deepEqual(house.fields.map((field) => [field.id, field.name, field.kind]), [["f_seat", "Seat", "text"], ["f_motto", "Motto", "text"], ["f_arms", "Arms or sigil", "text"]]);
  const doc = readDoc({ types: [house] });
  assert.deepEqual(doc.types.find((type) => type.id === "t_new"), house, "the saved type is the form's type");
});

test("a type keeps a reach only on the Factions shelf, only a real one, and never for gods", () => {
  const types = readDoc({
    types: [
      { id: "t_a", name: "A", shelf: "faction", reach: "city" },
      { id: "t_b", name: "B", shelf: "faction", reach: "galaxy" },
      { id: "t_c", name: "C", shelf: "lore", reach: "city" },
      { id: "t_d", name: "D", shelf: "faction", god: true, reach: "world" },
      { id: "t_e", name: "E", shelf: "faction" },
    ],
  }).types;
  const reachOf = (id) => types.find((type) => type.id === id)?.reach;
  assert.equal(reachOf("t_a"), "city");
  for (const id of ["t_b", "t_c", "t_d", "t_e"]) assert.equal(reachOf(id), undefined, id);
  assert.equal("reach" in types.find((type) => type.id === "t_e"), false, "a type nobody sized stores nothing");
});

console.log(`\n${passed} passed`);
