// Whose culture someone is of (the factions design, step 5; src/lib/
// worldforge/culture-ties.ts): a link worded "culture is" from a Cast member
// or a group to a lore entry filed as a culture, several with one first by
// the rule a group's "serves" ties follow. Pure: no database.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { CULTURE_IS, cultureOfLine, cultureShape, culturesSaid, cultureTies } = await import("../src/lib/worldforge/culture-ties.ts");
const { groupTies, linksWith, SERVES } = await import("../src/lib/worldforge/group-ties.ts");
const { LINK_LABELS, linkFingerprint, readDoc, readLink } = await import("../src/lib/worldforge/model.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const NAMES = { "lore:river": "River Folk", "lore:hill": "Hill Clans", "lore:ash": "Ashlanders", "lore:myth": "The Drowned Age", "faction:reed": "The Reed Clan", "faction:crown": "The River Crown", "faction:host": "The Host", "npc:mira": "Mira" };
const nameOf = (ref) => NAMES[ref] ?? "";
const CULTURES = new Set(["lore:river", "lore:hill", "lore:ash"]);
const isCulture = (ref) => CULTURES.has(ref);
let made = 0;
const link = (from, to, extra = {}) => ({ id: `l_${(made += 1)}`, from, to, label: CULTURE_IS, veracity: "known", oneway: false, rank: "", ...extra });
const of = (links, ref) => cultureTies(links, ref, nameOf, isCulture);

test("the tie is a link so worded, true, from a Cast member or a group to a lore entry", () => {
  assert.ok(LINK_LABELS.includes(CULTURE_IS), "the link editor offers the word");
  assert.equal(cultureShape(link("npc:mira", "lore:river")), true);
  assert.equal(cultureShape(link("faction:reed", "lore:river")), true);
  assert.equal(cultureShape(link("npc:mira", "lore:river", { label: "Culture Is " })), true, "the word as an author typed it");
  assert.equal(cultureShape(link("npc:mira", "lore:river", { veracity: "hidden" })), true, "a hidden truth is true");
  assert.equal(cultureShape(link("npc:mira", "lore:river", { veracity: "believed" })), false, "a false belief is no tie");
  assert.equal(cultureShape(link("location:ford", "lore:river")), false, "a place has no culture of its own");
  assert.equal(cultureShape(link("lore:hill", "lore:river")), false);
  assert.equal(cultureShape(link("npc:mira", "faction:reed")), false);
  for (const words of ["raised in", "of the culture", "culture", "formerly culture is", "member of"]) {
    assert.equal(cultureShape(link("npc:mira", "lore:river", { label: words })), false, `"${words}" is read as the tie`);
  }
});

test("only an entry filed as a culture is one, whatever the link says", () => {
  assert.deepEqual(of([link("npc:mira", "lore:myth")], "npc:mira"), [], "a history entry");
  assert.deepEqual(of([link("npc:mira", "lore:gone")], "npc:mira"), [], "an entry deleted since");
  assert.deepEqual(of([link("npc:mira", "lore:river")], "faction:reed"), [], "another's tie");
});

test("with one culture, that one is first, with no mark to set", () => {
  assert.deepEqual(of([link("npc:mira", "lore:river")], "npc:mira"), [{ to: "lore:river", first: true, hidden: false }]);
});

test("of several, the marked one is first; with none marked, the first by name, whatever the order of rows and ids", () => {
  const river = link("npc:mira", "lore:river");
  const hill = link("npc:mira", "lore:hill", { veracity: "hidden" });
  const ash = link("npc:mira", "lore:ash");
  const order = (links) => of(links, "npc:mira").map((tie) => `${nameOf(tie.to)}${tie.first ? " first" : ""}${tie.hidden ? " hidden" : ""}`);
  assert.deepEqual(order([river, hill, ash]), ["Ashlanders first", "Hill Clans hidden", "River Folk"]);
  assert.deepEqual(order([ash, river, hill].reverse()), ["Ashlanders first", "Hill Clans hidden", "River Folk"], "the order of rows changed the answer");
  assert.deepEqual(order([{ ...river, id: "aaa" }, { ...ash, id: "zzz" }, hill]), ["Ashlanders first", "Hill Clans hidden", "River Folk"], "the ids changed the answer");
  assert.deepEqual(order([{ ...river, first: true }, hill, ash]), ["River Folk first", "Ashlanders", "Hill Clans hidden"], "the first leads, the rest by name");
  assert.deepEqual(order([river, river, { ...river, id: "again" }]), ["River Folk first"], "one tie however many links say it");
  assert.deepEqual(order([{ ...river, first: true, veracity: "believed" }, hill, ash]), ["Ashlanders first", "Hill Clans hidden"], "a false belief led");
});

test("the mark is kept on a culture tie as it is on \"serves\", and on no other word", () => {
  const raw = { id: "l_a", from: "npc:mira", to: "lore:river", label: "culture is", veracity: "known", first: true };
  assert.equal(readLink(raw).first, true);
  assert.ok(!("first" in readLink({ ...raw, first: "yes" })));
  assert.ok(!("first" in readLink({ ...raw, label: "homeland is" })));
  assert.ok(!("first" in readLink({ ...raw, label: "formerly culture is" })), "a culture left behind is never first");
  const plain = readLink({ ...raw, first: undefined });
  assert.equal(linkFingerprint(plain), "npc:mira|lore:river|culture is|known|0|");
  assert.notEqual(linkFingerprint(readLink(raw)), linkFingerprint(plain), "marking a culture first is a change an import weighs");
  const doc = readDoc({ entries: {}, links: [raw, { id: "l_b", from: "npc:mira", to: "lore:ash", label: "culture is" }] });
  assert.equal(of(JSON.parse(JSON.stringify(doc.links)).reverse(), "npc:mira")[0].to, "lore:river", "through a document read whole");
});

test("saving a culture as first takes the mark off the entry's other cultures, and leaves the group it serves first alone", () => {
  const serves = { id: "s_1", from: "faction:reed", to: "faction:crown", label: SERVES, veracity: "known", oneway: false, rank: "", first: true };
  const other = { id: "s_2", from: "faction:reed", to: "faction:host", label: SERVES, veracity: "known", oneway: false, rank: "" };
  const river = link("faction:reed", "lore:river", { first: true });
  const hill = link("faction:reed", "lore:hill");
  const mira = link("npc:mira", "lore:river", { first: true });
  const marked = (links) => links.filter((entry) => entry.first).map((entry) => `${entry.from}>${entry.to}`).sort();
  const moved = linksWith([serves, other, river, hill, mira], { ...hill, first: true });
  assert.deepEqual(marked(moved), ["faction:reed>faction:crown", "faction:reed>lore:hill", "npc:mira>lore:river"]);
  assert.equal(moved.length, 5);
  // And the other way: a new overlord served first leaves the first culture.
  const served = linksWith([serves, other, river, hill, mira], { ...other, first: true });
  assert.deepEqual(marked(served), ["faction:reed>faction:host", "faction:reed>lore:river", "npc:mira>lore:river"]);
  assert.deepEqual(groupTies(served, "faction:reed", nameOf).map((tie) => [tie.to, tie.first]), [["faction:host", true], ["faction:crown", false]]);
  // A false belief neither takes the mark nor keeps it.
  const believed = linksWith([river, hill], { ...hill, first: true, veracity: "believed" });
  assert.deepEqual(marked(believed), ["faction:reed>lore:river"]);
});

test("the nearest in a line that names a culture gives its first; none gives nothing", () => {
  const links = [link("faction:crown", "lore:hill"), link("faction:crown", "lore:river", { first: true }), link("faction:host", "lore:ash")];
  const line = (...refs) => cultureOfLine(links, refs, nameOf, isCulture);
  assert.equal(line("faction:reed", "faction:host", "faction:crown"), "lore:ash", "the nearer group's");
  assert.equal(line("faction:reed", "faction:crown", "faction:host"), "lore:river", "its first, not its first by name");
  assert.equal(line("faction:reed"), null);
  assert.equal(line(), null);
});

test("in words for the storyteller's search: what the world knows, and apart from it what it does not", () => {
  const ties = (links) => culturesSaid(of(links, "npc:mira"), nameOf);
  assert.deepEqual(ties([]), { open: "", secret: "" });
  assert.deepEqual(ties([link("npc:mira", "lore:river")]), { open: "Culture: River Folk.", secret: "" }, "one culture is not called first");
  assert.deepEqual(ties([link("npc:mira", "lore:river", { first: true }), link("npc:mira", "lore:ash")]), { open: "Cultures: River Folk (first), Ashlanders.", secret: "" });
  assert.deepEqual(ties([link("npc:mira", "lore:river"), link("npc:mira", "lore:ash", { veracity: "hidden" })]), { open: "Culture: River Folk.", secret: "Culture: Ashlanders (first)." });
});

console.log(`${passed} tests passed`);
