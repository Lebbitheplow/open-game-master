// The two ties between groups that the game reads, and the tree they draw
// (the factions design, step 1; src/lib/worldforge/group-ties.ts): a group
// serves another, one of them first, or is a member of one. Pure: no
// database.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { CHAIN_MAX, groupShelf, groupTies, groupTree, linksWith, servesChain, servesFirst, tieKind, withoutFirst } = await import("../src/lib/worldforge/group-ties.ts");
const { linkFingerprint, readDoc, readLink } = await import("../src/lib/worldforge/model.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const NAMES = { "faction:crown": "The River Crown", "faction:reed": "The Reed Clan", "faction:ash": "Ash Company", "faction:league": "The Ford League", "faction:temple": "Temple of the Tide", "npc:mira": "Mira" };
const nameOf = (ref) => NAMES[ref] ?? ref;
let made = 0;
const link = (from, to, label = "serves", extra = {}) => ({ id: `l_${(made += 1)}`, from: `faction:${from}`, to: `faction:${to}`, label, veracity: "known", oneway: false, rank: "", ...extra });
const depths = (rows) => rows.map((row) => `${"  ".repeat(row.depth)}${row.ref.slice("faction:".length)}`);

test("the two ties are links between two groups, so worded and true; every other link is a plain fact", () => {
  assert.equal(tieKind(link("reed", "crown")), "serves");
  assert.equal(tieKind(link("reed", "league", "member of")), "member");
  assert.equal(tieKind(link("reed", "crown", "Serves ")), "serves", "the word as an author typed it");
  assert.equal(tieKind(link("reed", "crown", "serves", { veracity: "hidden" })), "serves", "a hidden truth is true");
  assert.equal(tieKind(link("reed", "crown", "serves", { veracity: "believed" })), null, "a false belief is no tie");
  for (const words of ["vassal of", "reports to", "liege of", "superior of", "allied with", "led by", "ruled by", "serves under"]) {
    assert.equal(tieKind(link("reed", "crown", words)), null, `"${words}" is read as a tie`);
  }
  assert.equal(tieKind({ ...link("reed", "crown"), from: "npc:mira" }), null, "a person who serves a group is the person's own matter");
  assert.equal(tieKind({ ...link("reed", "crown"), to: "location:ford" }), null);
});

test("a group that serves one group serves it first, with no mark to set", () => {
  const links = [link("reed", "crown")];
  assert.equal(servesFirst(links, "faction:reed", nameOf), "faction:crown");
  assert.equal(servesFirst(links, "faction:crown", nameOf), null, "an independent group serves nobody");
  assert.deepEqual(groupTies(links, "faction:reed", nameOf), [{ kind: "serves", to: "faction:crown", first: true, hidden: false, partyKnows: false, rank: "" }]);
});

test("of several, the marked one is first; with none marked, the first by name, whatever the order of rows and ids", () => {
  const a = link("reed", "crown");
  const b = link("reed", "ash");
  assert.equal(servesFirst([a, b], "faction:reed", nameOf), "faction:ash", "Ash Company before The River Crown");
  assert.equal(servesFirst([b, a], "faction:reed", nameOf), "faction:ash", "the order of rows changed the answer");
  assert.equal(servesFirst([{ ...b, id: "zzz" }, { ...a, id: "aaa" }], "faction:reed", nameOf), "faction:ash", "the ids changed the answer");
  const marked = [{ ...a, first: true }, b];
  assert.equal(servesFirst(marked, "faction:reed", nameOf), "faction:crown");
  assert.deepEqual(groupTies(marked, "faction:reed", nameOf).map((tie) => [tie.to, tie.first]), [["faction:crown", true], ["faction:ash", false]], "the first leads, the rest by name");
});

test("a group's ties: serves first, then the others, then what it is a member of with its rank; one tie however many links say it", () => {
  const links = [link("reed", "league", "member of", { rank: "Second Seat" }), link("reed", "crown"), link("reed", "crown"), link("reed", "temple", "member of"), link("crown", "reed", "allied with")];
  assert.deepEqual(
    groupTies(links, "faction:reed", nameOf).map((tie) => `${tie.kind} ${tie.to}${tie.rank ? ` (${tie.rank})` : ""}${tie.first ? " first" : ""}`),
    ["serves faction:crown first", "member faction:temple", "member faction:league (Second Seat)"],
  );
  assert.deepEqual(groupTies(links, "faction:crown", nameOf), [], "serving is not returned by the one served");
});

test("the chain goes up by serves first, nearest first, and never through a membership", () => {
  const links = [link("ash", "reed"), link("reed", "crown"), link("crown", "league", "member of")];
  assert.deepEqual(servesChain(links, "faction:ash", nameOf), ["faction:reed", "faction:crown"]);
  assert.deepEqual(servesChain(links, "faction:crown", nameOf), [], "an alliance gives no orders");
});

test("a loop ends where it began, and a long chain at the cap", () => {
  const loop = [link("reed", "crown"), link("crown", "reed")];
  assert.deepEqual(servesChain(loop, "faction:reed", nameOf), ["faction:crown"]);
  assert.deepEqual(servesChain(loop, "faction:crown", nameOf), ["faction:reed"]);
  const self = [{ ...link("reed", "reed") }];
  assert.deepEqual(servesChain(self, "faction:reed", nameOf), []);
  const long = Array.from({ length: 12 }, (_, index) => link(`g${index}`, `g${index + 1}`));
  const chain = servesChain(long, "faction:g0", nameOf);
  assert.equal(chain.length, CHAIN_MAX);
  assert.equal(chain.at(-1), `faction:g${CHAIN_MAX}`);
});

test("a hidden tie is followed by the server, and not by a reader it is kept from", () => {
  const links = [link("reed", "crown", "serves", { veracity: "hidden" })];
  assert.deepEqual(servesChain(links, "faction:reed", nameOf), ["faction:crown"]);
  assert.deepEqual(servesChain(links, "faction:reed", nameOf, (entry) => entry.veracity === "known"), []);
});

test("the tree: independent groups on top by name, each of the rest under the one it serves first", () => {
  const refs = ["faction:reed", "faction:league", "faction:crown", "faction:ash", "faction:temple"];
  const links = [link("reed", "crown"), link("ash", "reed"), link("temple", "crown"), link("reed", "league", "member of")];
  assert.deepEqual(depths(groupTree(refs, links, nameOf)), ["league", "crown", "  temple", "  reed", "    ash"]);
  assert.deepEqual(depths(groupTree(refs, [], nameOf)), ["ash", "temple", "league", "reed", "crown"], "with no ties it is the list by name");
});

test("a loop in the tree: each group shows once, the first by name on top, and the walk ends", () => {
  const refs = ["faction:reed", "faction:crown", "faction:ash", "faction:league"];
  const links = [link("reed", "crown"), link("crown", "reed"), link("ash", "reed")];
  const rows = groupTree(refs, links, nameOf);
  assert.deepEqual(depths(rows), ["league", "reed", "  ash", "  crown"], "The Reed Clan comes before The River Crown");
  assert.equal(new Set(rows.map((row) => row.ref)).size, refs.length, "a group shows twice or not at all");
  const three = [link("reed", "crown"), link("crown", "ash"), link("ash", "reed")];
  assert.deepEqual(depths(groupTree(refs, three, nameOf)), ["ash", "  crown", "    reed", "league"]);
});

test("a group whose first tie leads to one the reader is not shown sits on top, as an independent one does", () => {
  const links = [link("reed", "crown"), link("ash", "reed")];
  assert.deepEqual(depths(groupTree(["faction:reed", "faction:ash"], links, nameOf)), ["reed", "  ash"]);
});

const GROUPS = [{ id: "crown", name: "The River Crown" }, { id: "reed", name: "The Reed Clan" }, { id: "ash", name: "Ash Company" }, { id: "league", name: "The Ford League" }];

test("the shelf for whoever steers the story: every true tie, a hidden one said to be hidden", () => {
  const links = [link("reed", "crown", "serves", { veracity: "hidden" }), link("ash", "reed"), link("reed", "league", "member of", { rank: "Second Seat" }), link("ash", "crown", "serves", { veracity: "believed" })];
  const shelf = groupShelf(GROUPS, links, true);
  assert.deepEqual(shelf.tree, [{ id: "league", depth: 0 }, { id: "crown", depth: 0 }, { id: "reed", depth: 1 }, { id: "ash", depth: 2 }]);
  assert.deepEqual(shelf.ties.reed, [{ kind: "serves", id: "crown", name: "The River Crown", first: true, rank: "", hidden: true }, { kind: "member", id: "league", name: "The Ford League", first: false, rank: "Second Seat" }]);
  assert.deepEqual(shelf.ties.ash, [{ kind: "serves", id: "reed", name: "The Reed Clan", first: true, rank: "" }], "a false belief is no tie");
  assert.ok(!("crown" in shelf.ties));
});

test("the shelf for a player: only a tie that is common knowledge, that the party knows, between two groups they are shown", () => {
  const hiddenTruth = link("reed", "crown", "serves", { veracity: "hidden", partyKnows: true });
  const untold = link("ash", "reed");
  const told = link("ash", "league", "member of", { partyKnows: true });
  const flat = { tree: [{ id: "ash", depth: 0 }, { id: "league", depth: 0 }, { id: "reed", depth: 0 }, { id: "crown", depth: 0 }], ties: { ash: [{ kind: "member", id: "league", name: "The Ford League", first: false, rank: "" }] } };
  assert.deepEqual(groupShelf(GROUPS, [hiddenTruth, untold, told], false), flat);
  assert.deepEqual(groupShelf(GROUPS, [told], false), flat, "the answer is the one a world without those ties gives");
  const known = { ...untold, partyKnows: true };
  assert.deepEqual(groupShelf(GROUPS, [known], false).tree.find((row) => row.id === "ash"), { id: "ash", depth: 1 });
  // The Reed Clan is one they have not heard of: Ash Company's tie to it is gone with it.
  const unheard = groupShelf(GROUPS.filter((group) => group.id !== "reed"), [known, told], false);
  assert.deepEqual(unheard.tree, [{ id: "ash", depth: 0 }, { id: "league", depth: 0 }, { id: "crown", depth: 0 }]);
  assert.deepEqual(unheard.ties, flat.ties);
  assert.ok(!JSON.stringify(groupShelf(GROUPS, [hiddenTruth, known], false)).includes("hidden"), "a player is told what is hidden");
});

test("a link keeps its mark only on \"serves\", and a link nobody marked reads as it always has", () => {
  const raw = { id: "l_a", from: "faction:reed", to: "faction:crown", label: "serves", veracity: "known", first: true };
  assert.equal(readLink(raw).first, true);
  assert.ok(!("first" in readLink({ ...raw, first: false })));
  assert.ok(!("first" in readLink({ ...raw, first: "yes" })));
  assert.ok(!("first" in readLink({ ...raw, label: "member of" })), "a membership is never first");
  assert.ok(!("first" in readLink({ ...raw, label: "allied with" })));
  const plain = readLink({ ...raw, first: undefined });
  assert.deepEqual(Object.keys(plain).sort(), ["from", "id", "label", "oneway", "rank", "to", "veracity"]);
  assert.equal(linkFingerprint(plain), "faction:reed|faction:crown|serves|known|0|", "the print of a link kept before the mark existed changed");
  assert.notEqual(linkFingerprint(readLink(raw)), linkFingerprint(plain), "marking a link first is a change an import weighs");
  assert.deepEqual(withoutFirst(readLink(raw)), plain);
});

test("the mark survives a document read whole, as a bundle and a campaign's copy carry it", () => {
  const doc = readDoc({ entries: {}, links: [{ id: "l_a", from: "faction:reed", to: "faction:crown", label: "serves", first: true }, { id: "l_b", from: "faction:reed", to: "faction:ash", label: "serves" }] });
  assert.deepEqual(doc.links.map((entry) => entry.first === true), [true, false]);
  assert.equal(servesFirst(JSON.parse(JSON.stringify(doc.links)).reverse(), "faction:reed", nameOf), "faction:crown");
});

test("saving a link as first takes the mark off the others, and a false belief neither takes it nor keeps it", () => {
  const [crown, league, other] = [link("reed", "crown", "serves", { first: true }), link("reed", "league"), link("ash", "crown", "serves", { first: true })];
  const marked = (links) => links.filter((entry) => entry.first).map((entry) => `${entry.from}>${entry.to}`).sort();
  const moved = linksWith([crown, league, other], { ...league, first: true });
  assert.deepEqual(marked(moved), ["faction:ash>faction:crown", "faction:reed>faction:league"]);
  assert.equal(moved.length, 3);
  const believed = linksWith([crown, league, other], { ...league, first: true, veracity: "believed" });
  assert.deepEqual(marked(believed), ["faction:ash>faction:crown", "faction:reed>faction:crown"], "the tie the game reads lost its mark to a false belief");
  assert.equal(servesFirst(believed, "faction:reed", nameOf), "faction:crown");
});

console.log(`${passed} tests passed`);
