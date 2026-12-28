// World Health (src/lib/worldforge/health.ts): what code alone finds wrong or
// unfinished in a world. One case for each check, each with the entry that
// must be reported beside the ones that must not be, then the canon policy
// (a retired entry is never reported and never counts for anyone; a draft or
// an alternate is carried with its state), false beliefs, play's own columns,
// and a world at the document's caps read in one pass. Pure: no database, no
// server, no model.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { worldHealth, CONTRADICTION_KINDS, LOOSE_END_KINDS } = await import("../src/lib/worldforge/health.ts");
const { emptyDoc, readEntry, LIMITS } = await import("../src/lib/worldforge/model.ts");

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

console.log(`world health: ${passed} checks passed`);
