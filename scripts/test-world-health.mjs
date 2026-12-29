// World Health (src/lib/worldforge/health.ts): what code alone finds wrong or
// unfinished in a world. One case for each check, each with the entry that
// must be reported beside the ones that must not be, then the canon policy
// (a retired entry is never reported and never counts for anyone; a draft or
// an alternate is carried with its state), false beliefs, play's own columns,
// and a world at the document's caps read in one pass. Pure: no database, no
// server, no model.
//
// Then the findings an author leaves (src/lib/worldforge/silence.ts): what a
// finding's id is, that one left alone is listed apart and counted nowhere,
// that a silence is forgotten with its finding, what the document's floor
// keeps, and that a silence follows its entries and its row through a copy.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { worldHealth, CONTRADICTION_KINDS, LOOSE_END_KINDS } = await import("../src/lib/worldforge/health.ts");
const { worldHealth: health0, keptSilences } = await import("../src/lib/worldforge/health.ts");
const { emptyDoc, readEntry, readDoc, readSlice, remapDoc, pruneDoc, LIMITS } = await import("../src/lib/worldforge/model.ts");
const { findingId, moveSilences, joinSilences } = await import("../src/lib/worldforge/silence.ts");
const { applyRowOps, docOps } = await import("../src/lib/worldforge/ops.ts");
const { mergeSilences } = await import("../src/lib/worldforge/import-merge.ts");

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

const year = (yearNum) => ({ calendarId: "", yearNum, year: "" });
// A Cast member, with the years they were born and died in when given.
function person(id, name, { born, died, canon = "canon", table = {}, fields = {} } = {}) {
  return {
    ref: `npc:${id}`,
    shelf: "npc",
    name,
    table,
    entry: readEntry({ typeId: "t_character", canon, fields: { ...(born === undefined ? {} : { f_born: year(born) }), ...(died === undefined ? {} : { f_died: year(died) }), ...fields } }),
  };
}
const place = (id, name, { canon = "canon", table = {}, fields = { f_ruler: "The council" } } = {}) => ({ ref: `location:${id}`, shelf: "location", name, table, entry: readEntry({ typeId: "t_location", canon, fields }) });
const faction = (id, name, { canon = "canon", table = {}, fields = { f_seat: "The old mill" } } = {}) => ({ ref: `faction:${id}`, shelf: "faction", name, table, entry: readEntry({ typeId: "t_faction", canon, fields }) });
const link = (id, from, label, to, extra = {}) => ({ id, from, to, label, veracity: "known", oneway: false, rank: "", ...extra });
const event = (id, title, at, refs, canon = "canon") => ({ id, title, body: "", era: "", when: year(at), refs, canon });
const secret = (id, title, extra = {}) => ({ id, title, subject: "", notes: "", knownBy: [], partyKnows: false, ...extra });
const world = (parts = {}) => ({ ...emptyDoc(), ...parts });

const of = (health, kind) => [...health.contradictions, ...health.looseEnds].find((group) => group.kind === kind).findings;
const names = (health, kind) => of(health, kind).map((finding) => finding.entry?.name ?? finding.secret?.title);

test("the two lists hold every kind, in a fixed order", () => {
  const health = worldHealth(world(), []);
  assert.deepEqual(health.contradictions.map((group) => group.kind), [...CONTRADICTION_KINDS]);
  assert.deepEqual(health.looseEnds.map((group) => group.kind), [...LOOSE_END_KINDS]);
  assert.deepEqual(health.counts, { contradictions: 0, looseEnds: 0 });
});

test("an entry that dies before it is born", () => {
  const health = worldHealth(world(), [
    person("a", "Aldith", { born: 120, died: 90 }),
    person("b", "Berin", { born: 90, died: 120 }),
    person("c", "Cole", { born: 90 }),
    person("d", "Dara", { born: 100, died: 100 }),
  ]);
  assert.deepEqual(names(health, "dies-before-born"), ["Aldith"]);
  assert.equal(of(health, "dies-before-born")[0].years, 30);
  assert.equal(of(health, "dies-before-born")[0].entry.ref, "npc:a");
  assert.equal(health.counts.contradictions, 1);
});

test("a year read across calendars: born in one reckoning, dead in another", () => {
  const doc = world({ calendars: [{ id: "old", name: "Old", abbrev: "OR", epochOffset: 0, notes: "" }, { id: "new", name: "New", abbrev: "NR", epochOffset: 1000, notes: "" }] });
  const late = person("a", "Aldith");
  late.entry = readEntry({ typeId: "t_character", fields: { f_born: { calendarId: "new", yearNum: 10, year: "" }, f_died: { calendarId: "old", yearNum: 900, year: "" } } });
  const fine = person("b", "Berin");
  fine.entry = readEntry({ typeId: "t_character", fields: { f_born: { calendarId: "old", yearNum: 900, year: "" }, f_died: { calendarId: "new", yearNum: 10, year: "" } } });
  const health = worldHealth(doc, [late, fine]);
  assert.deepEqual(names(health, "dies-before-born"), ["Aldith"]);
  assert.equal(of(health, "dies-before-born")[0].years, 110);
});

test("a timeline event that involves an entry outside its lifespan", () => {
  const cast = [person("a", "Aldith", { born: 100, died: 160 }), person("b", "Berin", { born: 100 }), place("p", "Gullhaven")];
  const doc = world({
    events: [
      event("e3", "The wake", 172, ["npc:a", "npc:b"]),
      event("e1", "The founding", 88, ["npc:a", "location:p"]),
      event("e2", "The fair", 130, ["npc:a", "npc:b"]),
      event("e4", "An undated rumour", null, ["npc:a"]),
    ],
  });
  const health = worldHealth(doc, cast);
  const found = of(health, "event-outside-life");
  // In the timeline's order, not the order the events were entered in.
  assert.deepEqual(found.map((finding) => [finding.entry.name, finding.event.title, finding.side, finding.years]), [
    ["Aldith", "The founding", "before", 12],
    ["Aldith", "The wake", "after", 12],
  ]);
  // Each row carries its event's own id, so the row can open that event.
  assert.deepEqual(found.map((finding) => finding.event.id), ["e1", "e3"]);
  assert.equal(health.counts.contradictions, 2);
});

test("a child born before a parent, whichever end the link was added from", () => {
  const cast = [
    person("m", "Maren", { born: 100 }),
    person("k", "Kit", { born: 80 }),
    person("j", "Jory", { born: 70 }),
    person("o", "Odo", { born: 130 }),
    person("u", "Una"),
  ];
  const doc = world({
    links: [
      link("l1", "npc:m", "parent of", "npc:k"),
      link("l2", "npc:j", "child of", "npc:m"),
      link("l3", "npc:m", "parent of", "npc:o"),
      link("l4", "npc:m", "parent of", "npc:u"),
      // Said from both ends: still one finding.
      link("l5", "npc:k", "child of", "npc:m"),
    ],
  });
  const found = of(worldHealth(doc, cast), "born-before-parent");
  assert.deepEqual(found.map((finding) => [finding.entry.name, finding.parent.name, finding.years]), [["Jory", "Maren", 30], ["Kit", "Maren", 20]]);
});

test("a false belief makes nobody a parent, a resident or a member", () => {
  const cast = [person("m", "Maren", { born: 100 }), person("k", "Kit", { born: 80 }), place("p", "Gullhaven"), faction("f", "The Tallow Crew")];
  const believed = { veracity: "believed" };
  const doc = world({
    links: [link("l1", "npc:m", "parent of", "npc:k", believed), link("l2", "npc:k", "lives in", "location:p", believed), link("l3", "npc:k", "member of", "faction:f", believed)],
  });
  const health = worldHealth(doc, cast);
  assert.deepEqual(names(health, "born-before-parent"), []);
  assert.deepEqual(names(health, "empty-place"), ["Gullhaven"]);
  assert.deepEqual(names(health, "empty-faction"), ["The Tallow Crew"]);
  // A hidden truth is true, so it counts.
  const hidden = { veracity: "hidden" };
  const truth = worldHealth(world({ links: [link("l2", "npc:k", "lives in", "location:p", hidden), link("l3", "npc:k", "member of", "faction:f", hidden)] }), cast);
  assert.deepEqual(names(truth, "empty-place"), []);
  assert.deepEqual(names(truth, "empty-faction"), []);
});

test("a place with nobody living in it or located in it", () => {
  const cast = [
    person("a", "Aldith"),
    person("b", "Berin", { table: { home: "Saltmere" } }),
    place("p1", "Gullhaven"),
    place("p2", "The Lamp Tower"),
    place("p3", "Low Stair"),
    place("p4", "Saltmere"),
    place("p5", "The Reach", { table: { parts: "Gullhaven, Low Stair" } }),
    place("p6", "Empty Cove"),
  ];
  const doc = world({
    links: [
      link("l1", "npc:a", "lives in", "location:p1"),
      link("l2", "location:p2", "located in", "location:p1"),
      // A link that starts at the place does not fill it.
      link("l3", "location:p3", "located in", "location:p1"),
      link("l4", "npc:a", "guards", "location:p6"),
    ],
  });
  const health = worldHealth(doc, cast);
  // Gullhaven by links, Saltmere by a Cast member's home column, the Reach
  // by the Region map's parts.
  assert.deepEqual(names(health, "empty-place"), ["Empty Cove", "Low Stair", "The Lamp Tower"]);
});

test("a faction with no members: the link starts at the member", () => {
  const cast = [
    person("a", "Aldith"),
    person("b", "Berin", { table: { faction: "The Wardens" } }),
    faction("f1", "The Tallow Crew"),
    faction("f2", "The Wardens"),
    faction("f3", "The Quiet Hand"),
    faction("f4", "The Drowned Mother", { table: { god: true } }),
  ];
  const doc = world({
    links: [
      link("l1", "npc:a", "member of", "faction:f1", { rank: "Captain" }),
      // A link from the faction is not a member.
      link("l2", "faction:f3", "allied with", "faction:f1"),
      link("l3", "faction:f3", "member of", "faction:f1"),
    ],
  });
  // The Wardens by a Cast member's faction column; a god has no members.
  assert.deepEqual(names(worldHealth(doc, cast), "empty-faction"), ["The Quiet Hand"]);
  // Whoever leads a faction is one of its people, from whichever end the
  // link was written; a leader the world only believes in is nobody.
  const led = (links) => names(worldHealth(world({ links }), cast), "empty-faction");
  assert.deepEqual(led([link("l1", "npc:a", "leads", "faction:f1")]), ["The Quiet Hand"]);
  assert.deepEqual(led([link("l1", "faction:f1", "Led By", "npc:a")]), ["The Quiet Hand"]);
  assert.deepEqual(led([link("l1", "npc:a", "leads", "faction:f1", { veracity: "believed" })]), ["The Quiet Hand", "The Tallow Crew"]);
});

test("a secret nobody keeps", () => {
  const cast = [person("a", "Aldith"), person("r", "Rook", { canon: "retired" })];
  const doc = world({
    secrets: [
      secret("s1", "The warden sold the codes", { subject: "npc:a" }),
      secret("s2", "The bell is cracked", { knownBy: ["npc:a"] }),
      secret("s3", "The well is poisoned", { partyKnows: true }),
      secret("s4", "A ledger under the floor"),
      // Kept only by someone retired: nobody keeps it now.
      secret("s5", "The heir lives", { knownBy: ["npc:r"] }),
      // About someone retired: left alone with them.
      secret("s6", "Rook took the coin", { subject: "npc:r" }),
    ],
  });
  const found = of(worldHealth(doc, cast), "unkept-secret");
  assert.deepEqual(found.map((finding) => [finding.secret.title, finding.entry?.ref ?? null]), [
    ["A ledger under the floor", null],
    ["The heir lives", null],
    ["The warden sold the codes", "npc:a"],
  ]);
});

test("an entry whose type has fields and none are filled", () => {
  const lore = (id, name, typeId) => ({ ref: `lore:${id}`, shelf: "lore", name, entry: readEntry({ typeId }) });
  const cast = [
    person("a", "Aldith"),
    person("b", "Berin", { fields: { f_species: "Human" } }),
    person("c", "Cole", { born: 90 }),
    place("p", "Gullhaven", { fields: {} }),
    place("q", "Saltmere", { fields: { f_population: 0 } }),
    lore("x", "The Kelpwright Compact", "t_culture"),
    lore("y", "The Tide Bell", "t_artifact"),
  ];
  const found = of(worldHealth(world({ links: [link("l1", "npc:a", "lives in", "location:p"), link("l2", "npc:a", "lives in", "location:q")] }), cast), "blank-fields");
  // A type with no fields has nothing to fill in; a zero is a value.
  assert.deepEqual(found.map((finding) => finding.entry.name), ["Aldith", "Gullhaven", "The Tide Bell"]);
  assert.deepEqual(found[0].fields, ["Born", "Died", "Species"]);
  assert.deepEqual(found[2].fields, ["Made by"]);
});

test("a retired entry is never reported and never counts for anyone", () => {
  const retired = { canon: "retired" };
  const cast = [
    person("a", "Aldith", { born: 120, died: 90, ...retired }),
    person("m", "Maren", { born: 100, ...retired }),
    person("k", "Kit", { born: 80, died: 200 }),
    person("z", "Zell", { ...retired }),
    place("p", "Gullhaven", { ...retired, fields: {} }),
    place("q", "Saltmere"),
    faction("f", "The Tallow Crew", { ...retired, fields: {} }),
    faction("g", "The Wardens"),
  ];
  const doc = world({
    links: [link("l1", "npc:m", "parent of", "npc:k"), link("l2", "npc:z", "lives in", "location:q"), link("l3", "npc:z", "member of", "faction:g")],
    events: [event("e1", "The founding", 60, ["npc:a", "npc:m"]), event("e2", "A struck-out war", 10, ["npc:k"], "retired")],
  });
  const health = worldHealth(doc, cast);
  assert.equal(health.counts.contradictions, 0);
  // The retired place and faction are not listed; the ones whose only
  // resident and member is retired are.
  assert.deepEqual(names(health, "empty-place"), ["Saltmere"]);
  assert.deepEqual(names(health, "empty-faction"), ["The Wardens"]);
  assert.deepEqual(names(health, "blank-fields"), []);
});

test("a draft or an alternate is reported with its state", () => {
  const cast = [person("a", "Aldith", { born: 120, died: 90, canon: "draft" }), person("m", "Maren", { born: 100, canon: "alternate" }), person("k", "Kit", { born: 80 })];
  const doc = world({ links: [link("l1", "npc:m", "parent of", "npc:k")], events: [event("e1", "The other founding", 60, ["npc:k"], "alternate")] });
  const health = worldHealth(doc, cast);
  assert.equal(of(health, "dies-before-born")[0].entry.canon, "draft");
  assert.equal(of(health, "born-before-parent")[0].parent.canon, "alternate");
  assert.equal(of(health, "born-before-parent")[0].entry.canon, "canon");
  assert.equal(of(health, "event-outside-life")[0].event.canon, "alternate");
});

test("every row has its own id", () => {
  const cast = [person("a", "Aldith", { born: 120, died: 90 }), person("m", "Maren", { born: 130 }), place("p", "Gullhaven", { fields: {} })];
  const doc = world({
    links: [link("l1", "npc:m", "parent of", "npc:a")],
    events: [event("e1", "The founding", 60, ["npc:a", "npc:m"]), event("e2", "The fair", 200, ["npc:a"])],
    secrets: [secret("s1", "One"), secret("s2", "Two")],
  });
  const health = worldHealth(doc, cast);
  const ids = [...health.contradictions, ...health.looseEnds].flatMap((group) => group.findings.map((finding) => finding.id));
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, health.counts.contradictions + health.counts.looseEnds);
});

test("between groups with no people: an alliance has its member group, and a liege is not peopled by its vassal", () => {
  const groups = [faction("g", "The Guild"), faction("a", "The Alliance"), faction("v", "The Vassal"), faction("l", "The Liege")];
  const empty = (links) => names(worldHealth(world({ links }), groups), "empty-faction").sort();
  assert.deepEqual(empty([]), ["The Alliance", "The Guild", "The Liege", "The Vassal"]);
  // An alliance of groups is not empty; the group in it still has nobody.
  assert.deepEqual(empty([link("l1", "faction:g", "member of", "faction:a")]), ["The Guild", "The Liege", "The Vassal"]);
  // Serving gives no one to either: "serves" is a tie the game reads
  // (src/lib/worldforge/group-ties.ts), and not a word for belonging.
  assert.deepEqual(empty([link("l2", "faction:v", "serves", "faction:l")]), ["The Alliance", "The Guild", "The Liege", "The Vassal"]);
  assert.deepEqual(empty([link("l2", "faction:v", "serves", "faction:l", { first: true })]), ["The Alliance", "The Guild", "The Liege", "The Vassal"]);
});

test("ruling a place gives a group no people: \"ruled by\" is a tie the game reads, not a word for belonging", () => {
  const entries = [faction("c", "The Crown"), place("v", "Vessen")];
  const empty = (links) => names(worldHealth(world({ links }), entries), "empty-faction");
  assert.deepEqual(empty([]), ["The Crown"]);
  // Who rules here (src/lib/world/ruler-logic.ts) reads these two; a crown
  // with a land and nobody in it is still a loose end.
  assert.deepEqual(empty([link("l1", "location:v", "ruled by", "faction:c")]), ["The Crown"]);
  assert.deepEqual(empty([link("l1", "faction:c", "rules", "location:v")]), ["The Crown"]);
  const before = worldHealth(world({ links: [] }), entries).counts;
  assert.deepEqual(worldHealth(world({ links: [link("l1", "location:v", "ruled by", "faction:c")] }), entries).counts, before, "the link raises no finding of its own");
});

test("a world at the document's caps is read in one pass", () => {
  const cast = [];
  const links = [];
  for (let at = 0; at < LIMITS.entries; at += 1) {
    cast.push(person(`n${at}`, `Person ${at}`, { born: 100 + (at % 50), died: at % 7 === 0 ? 90 : 190 }));
  }
  for (let at = 0; at < LIMITS.links; at += 1) {
    links.push(link(`l${at}`, `npc:n${at % LIMITS.entries}`, "parent of", `npc:n${(at * 7 + 1) % LIMITS.entries}`));
  }
  const events = Array.from({ length: LIMITS.events }, (_, at) => event(`e${at}`, `Event ${at}`, at, [`npc:n${at}`, `npc:n${at + 1}`]));
  const started = performance.now();
  const health = worldHealth(world({ links, events }), cast);
  const took = performance.now() - started;
  assert.equal(of(health, "dies-before-born").length, Math.ceil(LIMITS.entries / 7));
  assert.ok(health.counts.contradictions > LIMITS.entries / 7);
  // A pass over the lists, not a list squared: seconds would mean a check
  // had gone back to searching every entry for each link.
  assert.ok(took < 2_000, `a full world took ${Math.round(took)} ms`);
});

// ---- findings left alone ----

// One finding of every kind: Maren dies before she is born, her son Kit is
// born before her and stands in an event before his own birth, nobody lives
// in Gullhaven, the Tallow Crew has no members, a relic has nothing filled
// in and nobody keeps a secret.
const saltCoast = (silences = []) => ({
  doc: world({
    links: [link("l1", "npc:maren", "parent of", "npc:kit")],
    events: [event("ev1", "The founding", 60, ["npc:kit"])],
    secrets: [secret("sec1", "The warden sold the codes")],
    silences,
  }),
  cast: [
    person("maren", "Maren", { born: 120, died: 90 }),
    person("kit", "Kit", { born: 80, died: 140 }),
    place("gull", "Gullhaven"),
    faction("crew", "The Tallow Crew"),
    { ref: "lore:relic", shelf: "lore", name: "Relic", table: {}, entry: readEntry({ typeId: "t_artifact" }) },
  ],
});
const EVERY_ID = ["dies:npc:maren", "event:ev1:npc:kit", "parent:npc:maren:npc:kit", "place:location:gull", "faction:faction:crew", "secret:sec1", "fields:lore:relic"];
const shownIds = (health) => [...health.contradictions, ...health.looseEnds].flatMap((group) => group.findings.map((finding) => finding.id));
const silenceFor = (finding) => ({ id: finding.id, ...finding.key });
const everySilence = () => {
  const { doc, cast } = saltCoast();
  return [...health0(doc, cast).contradictions, ...health0(doc, cast).looseEnds].flatMap((group) => group.findings.map(silenceFor));
};

test("a finding's id is its kind's word, its row and its entries, built from the parts a silence keeps", () => {
  const { doc, cast } = saltCoast();
  const health = worldHealth(doc, cast);
  assert.deepEqual(shownIds(health), EVERY_ID);
  for (const finding of [...health.contradictions, ...health.looseEnds].flatMap((group) => group.findings)) {
    assert.equal(finding.kind, finding.key.kind);
    assert.equal(findingId(finding.key), finding.id);
  }
  const parent = of(health, "born-before-parent")[0].key;
  assert.deepEqual(parent, { kind: "born-before-parent", refs: ["npc:maren", "npc:kit"], row: "" });
  assert.deepEqual(of(health, "event-outside-life")[0].key, { kind: "event-outside-life", refs: ["npc:kit"], row: "ev1" });
  assert.deepEqual(of(health, "unkept-secret")[0].key, { kind: "unkept-secret", refs: [], row: "sec1" });
});

test("a finding left alone is listed apart and counted nowhere, whatever its kind", () => {
  const all = everySilence();
  assert.equal(all.length, 7);
  for (const silence of all) {
    const { doc, cast } = saltCoast([silence]);
    const health = worldHealth(doc, cast);
    assert.deepEqual(health.left.map((finding) => finding.id), [silence.id], silence.kind);
    assert.deepEqual(shownIds(health), EVERY_ID.filter((id) => id !== silence.id), silence.kind);
    assert.equal(health.counts.contradictions + health.counts.looseEnds, 6, silence.kind);
  }
  const { doc, cast } = saltCoast(all);
  const health = worldHealth(doc, cast);
  assert.deepEqual(health.counts, { contradictions: 0, looseEnds: 0 });
  assert.deepEqual(shownIds(health), []);
  // Contradictions first, each kind in its list's order.
  assert.deepEqual(health.left.map((finding) => finding.id), EVERY_ID);
  // Bringing one back is taking its silence away.
  const back = worldHealth({ ...doc, silences: all.filter((silence) => silence.kind !== "dies-before-born") }, cast);
  assert.deepEqual(back.counts, { contradictions: 1, looseEnds: 0 });
  assert.equal(back.left.length, 6);
});

test("a silence is forgotten once its finding is gone, and the finding shows again when it comes back", () => {
  const all = everySilence();
  const { doc, cast } = saltCoast(all);
  assert.deepEqual(keptSilences(doc, cast), all, "every finding is still there");
  // Maren's dates put right: she no longer dies before she is born, and Kit
  // is no longer born before her.
  const fixed = cast.map((entity) => (entity.ref === "npc:maren" ? person("maren", "Maren", { born: 40, died: 90 }) : entity));
  const kept = keptSilences(doc, fixed);
  assert.deepEqual(kept.map((silence) => silence.id), EVERY_ID.filter((id) => id !== "dies:npc:maren" && id !== "parent:npc:maren:npc:kit"));
  // The mistake made again, with the list as it was kept: it is shown.
  const again = worldHealth({ ...doc, silences: kept }, cast);
  assert.deepEqual(shownIds(again), ["dies:npc:maren", "parent:npc:maren:npc:kit"]);
  assert.deepEqual(again.counts, { contradictions: 2, looseEnds: 0 });
  // A keeper for the secret, a retired town: both silences go.
  const kepter = { ...doc, secrets: [secret("sec1", "The warden sold the codes", { knownBy: ["npc:kit"] })] };
  const retired = cast.map((entity) => (entity.ref === "location:gull" ? place("gull", "Gullhaven", { canon: "retired" }) : entity));
  assert.deepEqual(keptSilences(kepter, retired).map((silence) => silence.kind).sort(), ["blank-fields", "born-before-parent", "dies-before-born", "empty-faction", "event-outside-life"]);
  assert.deepEqual(keptSilences(world(), cast), []);
});

test("the document's floor keeps a silence only when whole, and builds its id itself", () => {
  const read = (rows) => readSlice("silences", rows);
  const good = { kind: "empty-place", refs: ["location:gull"], row: "" };
  assert.deepEqual(read([good]), [{ id: "place:location:gull", kind: "empty-place", refs: ["location:gull"], row: "" }]);
  // An id that says something else is not believed.
  assert.deepEqual(read([{ ...good, id: "dies:npc:maren" }]).map((silence) => silence.id), ["place:location:gull"]);
  assert.deepEqual(read([{ kind: "unkept-secret", refs: [], row: "sec1" }]).map((silence) => silence.id), ["secret:sec1"]);
  assert.deepEqual(read([{ kind: "event-outside-life", refs: ["npc:kit"], row: "ev1" }]).map((silence) => silence.id), ["event:ev1:npc:kit"]);
  const bad = [
    "place:location:gull",
    null,
    { kind: "tidy-world", refs: ["location:gull"], row: "" },
    { kind: "empty-place", refs: [], row: "" },
    { kind: "empty-place", refs: ["gull"], row: "" },
    { kind: "empty-place", refs: "location:gull", row: "" },
    { kind: "empty-place", refs: ["location:gull", "location:other"], row: "" },
    { kind: "empty-place", refs: ["location:gull"], row: "ev1" },
    { kind: "born-before-parent", refs: ["npc:maren"], row: "" },
    { kind: "born-before-parent", refs: ["npc:maren", "kit"], row: "" },
    { kind: "born-before-parent", refs: ["npc:maren", "npc:kit", "npc:third"], row: "" },
    { kind: "event-outside-life", refs: ["npc:kit"], row: "" },
    { kind: "unkept-secret", refs: [], row: "" },
    { kind: "unkept-secret", refs: ["npc:kit"], row: "sec1" },
    { kind: "constructor", refs: ["npc:kit"], row: "" },
  ];
  assert.deepEqual(read(bad), []);
  assert.deepEqual(read([good, ...bad, good]).length, 1, "each finding once");
  const many = Array.from({ length: LIMITS.silences + 50 }, (_, at) => ({ kind: "empty-place", refs: [`location:p${at}`], row: "" }));
  assert.equal(read(many).length, LIMITS.silences);
  // A document kept before silences reads as having none, and one with them
  // keeps them through a read.
  assert.deepEqual(readDoc({ links: [] }).silences, []);
  assert.deepEqual(readDoc({ silences: [good, "junk"] }).silences.map((silence) => silence.id), ["place:location:gull"]);
});

test("a copy that renumbers entries takes each silence along, and drops one whose entry stayed behind", () => {
  const all = everySilence();
  const { doc } = saltCoast(all);
  const renumber = (ref) => ref.replace(/:(.+)$/, ":copy-$1");
  const moved = remapDoc(doc, renumber);
  assert.deepEqual(moved.silences.map((silence) => silence.id), [
    "dies:npc:copy-maren",
    "event:ev1:npc:copy-kit",
    "parent:npc:copy-maren:npc:copy-kit",
    "place:location:copy-gull",
    "faction:faction:copy-crew",
    "secret:sec1",
    "fields:lore:copy-relic",
  ]);
  for (const silence of moved.silences) assert.equal(findingId(silence), silence.id);
  // Maren did not travel: what was about her alone, and about her and Kit,
  // is dropped rather than kept about fewer people.
  const without = remapDoc(doc, (ref) => (ref === "npc:maren" ? null : renumber(ref)));
  assert.deepEqual(without.silences.map((silence) => silence.kind), ["event-outside-life", "empty-place", "empty-faction", "unkept-secret", "blank-fields"]);
  // An entry deleted here takes its silences with it.
  assert.deepEqual(pruneDoc(doc, new Set(["npc:kit", "location:gull"])).silences.map((silence) => silence.id), ["event:ev1:npc:kit", "place:location:gull", "secret:sec1"]);
});

test("an import that gives an event or a secret a new id moves the silence about it, and adds to the world's own", () => {
  const all = everySilence();
  const rows = (slice, id) => ({ events: { ev1: "ev_new" }, secrets: { sec1: "sec_new" } })[slice][id] ?? null;
  const moved = moveSilences(all, (ref) => ref, rows);
  assert.deepEqual(moved.filter((silence) => silence.row).map((silence) => silence.id), ["event:ev_new:npc:kit", "secret:sec_new"]);
  assert.equal(moved.length, 7);
  // A row the import did not bring: its silence is dropped.
  assert.deepEqual(moveSilences(all, (ref) => ref, () => null).map((silence) => silence.kind), ["dies-before-born", "born-before-parent", "empty-place", "empty-faction", "blank-fields"]);
  const own = { id: "place:location:home", kind: "empty-place", refs: ["location:home"], row: "" };
  const target = world({ silences: [own, all[0]] });
  const plan = { events: new Map([["ev1", "ev_new"]]), secrets: new Map([["sec1", "sec_new"]]) };
  mergeSilences(target, all, plan);
  assert.deepEqual(target.silences.map((silence) => silence.id), ["place:location:home", "dies:npc:maren", "event:ev_new:npc:kit", "parent:npc:maren:npc:kit", "place:location:gull", "faction:faction:crew", "secret:sec_new", "fields:lore:relic"]);
  assert.equal(joinSilences(target.silences, all, 3).length, 3, "never past the cap");
});

test("two editors who each leave a finding both keep theirs, and one brought back by both is gone once", () => {
  const all = everySilence();
  const seen = world({ silences: [all[0]] });
  // Each worked out its change against the document it was showing.
  const mine = docOps(seen, { silences: [all[0], all[1]] });
  const theirs = docOps(seen, { silences: [all[0], all[2]] });
  const first = applyRowOps(seen, mine);
  const second = applyRowOps(first.doc, theirs);
  assert.deepEqual(second.doc.silences.map((silence) => silence.id), [all[0].id, all[1].id, all[2].id]);
  assert.deepEqual([...first.conflicts, ...second.conflicts], []);
  // Both bring the first one back, and one of them also leaves a fourth.
  const back = docOps(seen, { silences: [] });
  const backAndMore = docOps(seen, { silences: [all[3]] });
  const third = applyRowOps(applyRowOps(second.doc, back).doc, backAndMore);
  assert.deepEqual(third.doc.silences.map((silence) => silence.id), [all[1].id, all[2].id, all[3].id]);
  assert.deepEqual(third.conflicts, []);
  // A row that is not a silence is not saved as one.
  const junk = applyRowOps(seen, { silences: { upsert: [{ row: { id: "x", kind: "tidy-world", refs: [], row: "" }, base: null }], remove: [] } });
  assert.deepEqual(junk.doc.silences, [all[0]]);
});

console.log(`world health: ${passed} checks passed`);
