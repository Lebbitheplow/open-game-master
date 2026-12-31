// A tie that has ended (the factions design, step 5; src/lib/worldforge/
// formerly.ts): the same link with its words opened by "formerly", with the
// years it held and a short note. The wording, the mark as the document
// keeps it, and the rule the whole design rests on: no reader of a live tie
// takes a past one for it. Pure: no database.
import assert from "node:assert/strict";
import { register } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

register("./lib/register-alias.mjs", import.meta.url);

const { PAST_NOTE_MAX, PAST_WORDS_MAX, PAST_YEAR_MAX, isPast, liveWords, pastSaid, pastSlot, pastWords, pastYears } = await import("../src/lib/worldforge/formerly.ts");
const { LINK_LABELS, linkFingerprint, readDoc, readLink } = await import("../src/lib/worldforge/model.ts");
const { groupShelf, groupTies, groupTree, linksWith, servesChain, tieKind } = await import("../src/lib/worldforge/group-ties.ts");
const { cultureTies } = await import("../src/lib/worldforge/culture-ties.ts");
const { rulerTies, isRulerTie } = await import("../src/lib/world/ruler-logic.ts");
const { homelandOf, isHomelandTie } = await import("../src/lib/world/subject-logic.ts");
const { playAdapters, playFieldOf, ALL_PLAY_FIELDS } = await import("../src/lib/worldforge/play-fields.ts");
const { chain, family } = await import("../src/lib/worldforge/web.ts");
const { worldHealth } = await import("../src/lib/worldforge/health.ts");
const { readEntry } = await import("../src/lib/worldforge/model.ts");
const { LinkEditor } = await import("../src/app/workshop/world/LinkEditor.tsx");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

test("the wording: \"formerly\" opens the tie's own words, read as an author typed them", () => {
  assert.equal(pastWords("serves"), "formerly serves");
  assert.equal(pastWords("  member of "), "formerly member of");
  assert.equal(pastWords("formerly serves"), "formerly serves", "said twice");
  assert.equal(pastWords(""), "");
  assert.equal(liveWords("formerly serves"), "serves");
  assert.equal(liveWords("Formerly  Serves"), "Serves");
  assert.equal(liveWords("serves"), "serves");
  assert.equal(isPast("formerly serves"), true);
  assert.equal(isPast("FORMERLY ruled by"), true);
  assert.equal(isPast("serves"), false);
  assert.equal(isPast("formerly"), false, "the opening alone names no tie");
  assert.equal(isPast("formerlyserves"), false);
  assert.equal(isPast("was formerly of"), false, "an author's own words that only hold the word");
});

test("a past tie its author worded keeps their letters until its words are changed", () => {
  for (const was of ["Formerly serves", "formerly  serves", "FORMERLY Sworn to"]) assert.equal(pastWords(liveWords(was), was), was);
  assert.equal(pastWords("member of", "Formerly serves"), "formerly member of", "other words are a new wording");
  assert.equal(pastWords("serves", "serves"), "formerly serves", "a live tie ended now");
  assert.equal(pastWords("serves", undefined), "formerly serves");
});

test("past words fit the 60 letters a link's words are held to", () => {
  const long = "x".repeat(60);
  assert.equal(pastWords(long).length, 60);
  assert.equal(liveWords(pastWords(long)).length, PAST_WORDS_MAX);
  assert.equal(readLink({ from: "npc:a", to: "faction:b", label: pastWords(long) }).label, pastWords(long));
});

test("the years and the note are kept only on a past tie, only the parts written", () => {
  assert.deepEqual(pastSlot({ since: " 1203 ", until: "1210", note: "Left after the purge." }, "formerly serves"), { past: { since: "1203", until: "1210", note: "Left after the purge." } });
  assert.deepEqual(pastSlot({ until: 1210 }, "formerly serves"), { past: { until: "1210" } }, "a year written as a number");
  assert.deepEqual(pastSlot({ since: "", until: " ", note: "" }, "formerly serves"), {});
  assert.deepEqual(pastSlot({ since: "1203" }, "serves"), {}, "a live tie has no past");
  assert.deepEqual(pastSlot(undefined, "formerly serves"), {});
  assert.deepEqual(pastSlot("1203", "formerly serves"), {});
  const cut = pastSlot({ since: "y".repeat(80), note: "n".repeat(400) }, "formerly serves").past;
  assert.deepEqual([cut.since.length, cut.note.length], [PAST_YEAR_MAX, PAST_NOTE_MAX]);
});

test("a link read from a document: the mark stays on past words, and a link nobody dated reads as it always has", () => {
  const raw = { id: "l_a", from: "faction:reed", to: "faction:crown", label: "formerly serves", veracity: "known", past: { since: "1203", until: "1210", note: "Sold out at the ford." } };
  assert.deepEqual(readLink(raw).past, raw.past);
  assert.ok(!("past" in readLink({ ...raw, label: "serves" })), "made live again, the years go");
  assert.ok(!("past" in readLink({ ...raw, past: {} })));
  const plain = readLink({ ...raw, past: undefined });
  assert.deepEqual(Object.keys(plain).sort(), ["from", "id", "label", "oneway", "rank", "to", "veracity"]);
  assert.ok(!("first" in readLink({ ...raw, first: true })), "a past tie is never served first");
  assert.equal(readLink({ ...raw, label: "formerly member of", rank: "Warden" }).rank, "Warden", "a membership that ended keeps the rank it was held at");
  assert.equal(readLink({ ...raw, label: "formerly serves", rank: "Warden" }).rank, "", "a rank is a membership's, live or past");
  const doc = readDoc({ entries: {}, links: [raw] });
  assert.deepEqual(JSON.parse(JSON.stringify(doc.links))[0].past, raw.past, "a bundle and a campaign's copy carry the document whole");
});

test("the years and the note are part of what a link says, and add nothing to the print of a link without them", () => {
  const live = readLink({ id: "l_a", from: "faction:reed", to: "faction:crown", label: "serves" });
  assert.equal(linkFingerprint(live), "faction:reed|faction:crown|serves|known|0|", "the print of a link kept before the mark existed changed");
  const past = readLink({ ...live, label: "formerly serves" });
  assert.equal(linkFingerprint(past), "faction:reed|faction:crown|formerly serves|known|0|");
  const dated = readLink({ ...past, past: { until: "1210" } });
  assert.notEqual(linkFingerprint(dated), linkFingerprint(past), "a year set is a change an import weighs");
  assert.notEqual(linkFingerprint(readLink({ ...past, past: { until: "1210", note: "Fled." } })), linkFingerprint(dated));
  assert.notEqual(linkFingerprint(readLink({ ...past, past: { since: "1210" } })), linkFingerprint(dated), "since and until are told apart");
});

test("the years in words", () => {
  const words = { span: (since, until) => `${since}-${until}`, since: (year) => `>${year}`, until: (year) => `<${year}` };
  assert.equal(pastYears({ since: "1203", until: "1210" }, words), "1203-1210");
  assert.equal(pastYears({ since: "1203" }, words), ">1203");
  assert.equal(pastYears({ until: "1210" }, words), "<1210");
  assert.equal(pastYears({ note: "Fled." }, words), "");
  assert.equal(pastYears(undefined, words), "");
  assert.equal(pastSaid({ since: "1203", until: "1210", note: "Fled." }), " (1203 to 1210; Fled.)");
  assert.equal(pastSaid({ until: "1210" }), " (until 1210)");
  assert.equal(pastSaid({ since: "1203" }), " (from 1203)");
  assert.equal(pastSaid({ note: "Fled." }), " (Fled.)");
  assert.equal(pastSaid(undefined), "");
});

// ---- no reader of a live tie takes a past one for it ----------------------

// A world where every word the game reads is said once between ends of the
// right shelves, so each reader below has something to find.
const NAMES = {
  "faction:crown": "The River Crown", "faction:reed": "The Reed Clan", "faction:ash": "Ash Company", "faction:league": "The Ford League",
  "npc:mira": "Mira", "npc:tam": "Tam", "location:ford": "The Ford", "location:vessen": "Vessen", "lore:folk": "River Folk",
};
const nameOf = (ref) => NAMES[ref] ?? "";
const TIES = [
  ["faction:reed", "serves", "faction:crown"],
  ["faction:ash", "serves", "faction:reed"],
  ["faction:reed", "member of", "faction:league"],
  ["location:ford", "ruled by", "faction:crown"],
  ["faction:league", "rules", "location:vessen"],
  ["npc:mira", "member of", "faction:reed"],
  ["npc:tam", "leads", "faction:ash"],
  ["faction:ash", "led by", "npc:tam"],
  ["npc:mira", "lives in", "location:ford"],
  ["npc:tam", "located in", "location:vessen"],
  ["location:ford", "located in", "location:vessen"],
  ["npc:mira", "culture is", "lore:folk"],
  ["faction:reed", "culture is", "lore:folk"],
  ["npc:mira", "homeland is", "location:vessen"],
  ["npc:mira", "parent of", "npc:tam"],
  ["npc:tam", "child of", "npc:mira"],
  ["npc:mira", "spouse of", "npc:tam"],
  ["npc:mira", "sibling of", "npc:tam"],
  ["npc:mira", "superior of", "npc:tam"],
  ["npc:tam", "reports to", "npc:mira"],
  ["npc:mira", "liege of", "npc:tam"],
  ["npc:tam", "vassal of", "npc:mira"],
];
const worded = (word) => TIES.map(([from, label, to], index) => readLink({ id: `l_${index}`, from, to, label: word(label) }));
const GROUPS = ["crown", "reed", "ash", "league"].map((id) => ({ id, name: NAMES[`faction:${id}`] }));
const ENTITIES = Object.entries(NAMES).map(([ref, name]) => ({
  ref,
  shelf: ref.split(":")[0],
  name,
  table: ref === "lore:folk" ? { category: "culture" } : {},
  entry: readEntry({ typeId: ref.startsWith("npc:") ? "t_character" : ref.startsWith("faction:") ? "t_faction" : ref.startsWith("location:") ? "t_location" : "t_culture", canon: "canon" }),
}));
const live = new Set(Object.keys(NAMES));
const flat = (value) => JSON.stringify(value, (key, entry) => (entry instanceof Map ? [...entry].map(([k, v]) => [k, v instanceof Set ? [...v] : v]) : entry instanceof Set ? [...entry] : entry));

// What every reader of a live tie makes of a set of links.
function readings(links) {
  const groupRefs = GROUPS.map((group) => `faction:${group.id}`);
  return {
    kinds: links.map(tieKind),
    ties: groupRefs.map((ref) => groupTies(links, ref, nameOf)),
    chains: groupRefs.map((ref) => servesChain(links, ref, nameOf)),
    tree: groupTree(groupRefs, links, nameOf),
    shelf: groupShelf(GROUPS, links, true),
    rulers: flat(rulerTies(links)),
    rulerWords: links.map((link) => isRulerTie(link.label, link.from.split(":")[0], link.to.split(":")[0])),
    cultures: ["npc:mira", "faction:reed"].map((ref) => cultureTies(links, ref, nameOf, (other) => other === "lore:folk")),
    homeland: homelandOf(links, "npc:mira", (id) => NAMES[`location:${id}`] ?? ""),
    homelandWords: links.map((link) => isHomelandTie(link.label, link.from.split(":")[0], link.to.split(":")[0])),
    playFields: links.map((link) => playFieldOf(link.label, link.to.split(":")[0], link.from.split(":")[0])),
    adapters: ["npc:mira", "npc:tam", "location:ford"].map((ref) => playAdapters({ links }, ref, {}, new Map(Object.entries(NAMES)), ALL_PLAY_FIELDS)),
    family: flat(family(links, live, "truth")),
    chart: flat(chain(links, live, "truth")),
    health: flat(worldHealth({ ...readDoc({ entries: {} }), links }, ENTITIES)),
  };
}

test("every live reader finds its tie in the world this suite reads", () => {
  const read = readings(worded((label) => label));
  assert.deepEqual(read.kinds.filter(Boolean), ["serves", "serves", "member"]);
  assert.equal(read.chains[2].length, 2, "Ash Company serves the clan that serves the crown");
  assert.equal(JSON.parse(read.rulers).length, 2);
  assert.deepEqual(read.cultures.map((ties) => ties.length), [1, 1]);
  assert.deepEqual(read.homeland, { placeId: "vessen", open: true });
  assert.equal(read.playFields.filter(Boolean).length, 5);
  assert.ok(JSON.parse(read.family).spouses.length && JSON.parse(read.chart).edges.length);
});

test("a past tie is a tie to none of them: group ties, the tree, the chain a style comes down, rulers, cultures, homeland, play's columns, the family tree, the chart, World Health", () => {
  // The same links in an author's own words are plain facts to every reader.
  const plain = readings(worded((label) => `once ${label}`));
  const past = readings(worded(pastWords));
  assert.deepEqual(past, plain);
  assert.deepEqual(past.kinds.filter(Boolean), []);
  assert.deepEqual(past.tree.map((row) => row.depth), [0, 0, 0, 0], "every group stands alone");
  assert.equal(past.rulers, "[]");
  assert.equal(past.homeland, null);
  assert.deepEqual(past.cultures, [[], []]);
  assert.deepEqual(past.playFields.filter(Boolean), []);
  // And as an author may type it.
  assert.deepEqual(readings(worded((label) => `Formerly ${label}`)), plain);
});

test("every word WorldForge offers has its past, and none of them reads as the live word", () => {
  for (const word of LINK_LABELS) {
    assert.equal(isPast(pastWords(word)), true, word);
    assert.equal(liveWords(pastWords(word)), word);
    assert.ok(!LINK_LABELS.includes(pastWords(word)), `"${pastWords(word)}" is offered as a live word`);
  }
});

test("ending a tie that was served first hands the lead to the next, by the rule for an unmarked one", () => {
  const crown = readLink({ id: "l_a", from: "faction:reed", to: "faction:crown", label: "serves", first: true });
  const league = readLink({ id: "l_b", from: "faction:reed", to: "faction:league", label: "serves" });
  const ended = linksWith([crown, league], readLink({ ...crown, label: pastWords(crown.label), past: { until: "1210" } }));
  assert.deepEqual(groupTies(ended, "faction:reed", nameOf).map((tie) => [tie.to, tie.first]), [["faction:league", true]]);
  assert.deepEqual(ended.find((link) => link.id === "l_a"), { id: "l_a", from: "faction:reed", to: "faction:crown", label: "formerly serves", veracity: "known", oneway: false, rank: "", past: { until: "1210" } });
});

// The editor (LinkEditor.tsx), drawn as the wiki draws it. Play's own columns
// are not links, so ending a link does not move them, and the editor says so.
test("ending a tie that play keeps a column for says play's value stays, where a live one says how the link reaches it", () => {
  const doc = readDoc({ entries: {}, links: [] });
  const at = (ref, shelf, name) => ({ ref, shelf, id: ref, name, tagline: "", text: "", aliases: [], tags: [], portrait: "", entry: readEntry({}), table: {}, createdAt: "" });
  const [mira, reed, ford, vale] = [at("npc:mira", "npc", "Mira"), at("faction:reed", "faction", "The Reed Clan"), at("location:ford", "location", "The Ford"), at("location:vale", "location", "The Vale")];
  const note = (from, to, label) => {
    const html = renderToStaticMarkup(createElement(LinkEditor, { doc, entities: [mira, reed, ford, vale], from, link: readLink({ id: "l_a", from: from.ref, to: to.ref, label }), onSave() {}, onCancel() {} }));
    return html.match(/data-testid="world-link-play-note">([^<]*)</)?.[1] ?? "";
  };
  assert.match(note(mira, reed, "member of"), /its own faction for Mira\. This link changes it only when/);
  assert.match(note(mira, reed, "formerly member of"), /its own faction for Mira\. Ending this link leaves it as it is/);
  assert.match(note(mira, ford, "formerly lives in"), /its own home for Mira\. Ending this link/);
  assert.match(note(ford, vale, "located in"), /Part of for The Ford\. This link sets it/);
  assert.match(note(ford, vale, "formerly located in"), /Part of for The Ford\. Ending this link leaves it as it is/);
  assert.equal(note(mira, reed, "formerly serves"), "", "a tie play keeps no column for");
});

console.log(`${passed} tests passed`);
