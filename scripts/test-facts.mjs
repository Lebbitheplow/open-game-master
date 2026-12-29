// World-fact logic: candidate normalization, dedup/supersede classification,
// prompt rendering bounds, known_by scoping, and the extended chapter JSON.
import assert from "node:assert/strict";
import {
  classifyCandidate,
  factSimilarity,
  foundingFactKept,
  sameMatter,
  sceneFacts,
  factVisibleTo,
  normalizeCandidate,
  normalizeSubject,
  parseKnownBy,
  renderFactsForPrompt,
  serializeKnownBy,
} from "../src/lib/dm/fact-logic.ts";
import { countsFromTheTelling } from "../src/lib/dm/fact-age-logic.ts";
import { parseChapterJson } from "../src/lib/dm/chapter-logic.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("normalizeCandidate bounds and validates", () => {
  assert.equal(normalizeCandidate({ category: "nonsense", fact: "x" }), null);
  assert.equal(normalizeCandidate({ category: "npc", fact: "" }), null);
  const ok = normalizeCandidate({
    category: "NPC",
    subject: "  Marla the Fence!  ",
    fact: ` ${"y".repeat(400)}`,
  });
  assert.equal(ok.category, "npc");
  assert.equal(ok.subject, "marla the fence");
  assert.equal(ok.fact.length, 300);
});

test("normalizeSubject strips punctuation and case", () => {
  assert.equal(normalizeSubject("The Duke's Keep, north wing"), "the duke s keep north wing");
});

test("similarity finds rewordings and misses different facts", () => {
  assert.ok(
    factSimilarity(
      "Marla holds the vault key",
      "Marla still holds the vault key she took",
    ) >= 0.7,
  );
  assert.ok(factSimilarity("Marla holds the vault key", "The bridge at Dunfall collapsed") < 0.3);
});

const onFile = [
  { category: "npc", subject: "marla", fact: "Marla holds the vault key." },
  { category: "world", subject: "", fact: "The bridge at Dunfall collapsed." },
];

test("same subject, same statement dedups", () => {
  assert.equal(
    classifyCandidate(
      { category: "npc", subject: "Marla", fact: "Marla still holds the vault key." },
      onFile,
    ),
    "duplicate",
  );
});

test("same subject, new statement supersedes", () => {
  assert.equal(
    classifyCandidate(
      { category: "npc", subject: "Marla", fact: "Marla fled the city after the heist." },
      onFile,
    ),
    "supersedes",
  );
});

test("unknown subject is new", () => {
  assert.equal(
    classifyCandidate(
      { category: "npc", subject: "Brother Aldous", fact: "Brother Aldous owes the party 50 gold." },
      onFile,
    ),
    "new",
  );
});

test("subjectless near-identical wording dedups; different wording does not", () => {
  assert.equal(
    classifyCandidate(
      { category: "world", subject: "", fact: "The Dunfall bridge has collapsed." },
      onFile,
    ),
    "duplicate",
  );
  assert.equal(
    classifyCandidate(
      { category: "world", subject: "", fact: "A plague spreads through the lowlands." },
      onFile,
    ),
    "new",
  );
});

test("category mismatch never dedups", () => {
  assert.equal(
    classifyCandidate(
      { category: "lore", subject: "marla", fact: "Marla holds the vault key." },
      onFile,
    ),
    "new",
  );
});

function fakeFact(overrides) {
  return {
    category: "world",
    subject: "",
    fact: "Something happened.",
    pinned: false,
    knownBy: "party",
    ...overrides,
  };
}

test("render splits dm-only facts from party facts", () => {
  const { party, dmOnly } = renderFactsForPrompt([
    fakeFact({ fact: "The gate fell." }),
    fakeFact({ knownBy: "dm", fact: "The baron ordered the gate sabotaged." }),
  ]);
  assert.ok(party.includes("The gate fell."));
  assert.ok(!party.includes("baron"));
  assert.ok(dmOnly.includes("baron"));
});

test("render caps unpinned facts per category", () => {
  const many = Array.from({ length: 12 }, (_, index) =>
    fakeFact({ fact: `Distinct happening number ${index} occurred in the realm.` }),
  );
  const { party } = renderFactsForPrompt(many);
  assert.equal(party.split("\n").length, 6);
});

// Arc run 2026-12-28, #68: seven pieces of news the party had just heard took
// the six places of who the people it met are.
test("what the table played keeps its place before what the world did off screen", () => {
  const news = Array.from({ length: 7 }, (_, index) => fakeFact({ category: "npc", subject: `rumour ${index}`, fact: `Word ${index} came down the road.`, offScreen: true }));
  const { party } = renderFactsForPrompt([...news, fakeFact({ category: "npc", subject: "thessaly", fact: "Thessaly holds the Fourth Lamp." })]);
  const lines = party.split("\n");
  assert.equal(lines.length, 6);
  assert.match(lines[0], /Thessaly holds the Fourth Lamp/);
  assert.match(lines[1], /Word 0/, "the rest of the places are the news', newest first");
});

test("a fact that counts from its telling says when that was", () => {
  const { party } = renderFactsForPrompt([fakeFact({ fact: "The Third Lamp went silent six days ago.", notedOn: "Bloom 4, year 1" })]);
  assert.match(party, /six days ago\. \(noted Bloom 4, year 1\)$/);
  for (const counted of ["The garrison went silent six days ago.", "De garnizoen zwijgt sinds zes dagen geleden.", "Die Garnison schweigt seit vor sechs Tagen.", "La garnison s'est tue il y a six jours.", "La guarnigione tace da sei giorni fa.", "A guarnição calou-se há seis dias.", "La guarnición calló hace seis días.", "Гарнизон замолчал шесть дней назад."]) {
    assert.ok(countsFromTheTelling(counted), counted);
  }
  for (const standing of ["Thessaly has held the Fourth Lamp for sixty years.", "Agora is a market town.", "The Hierarch was crowned on Bloom 4."]) {
    assert.ok(!countsFromTheTelling(standing), standing);
  }
});

test("pinned facts always render, beyond caps and budget", () => {
  const filler = Array.from({ length: 30 }, (_, index) =>
    fakeFact({ fact: `${"padding ".repeat(30)}entry ${index}` }),
  );
  const pinnedLast = fakeFact({ pinned: true, fact: "This pinned truth must survive." });
  const { party } = renderFactsForPrompt([...filler, pinnedLast]);
  assert.ok(party.includes("This pinned truth must survive."));
});

test("render stays within a bounded size for unpinned facts", () => {
  const many = Array.from({ length: 100 }, (_, index) =>
    fakeFact({
      category: ["location", "npc", "promise", "world", "party", "lore"][index % 6],
      subject: `subject ${index}`,
      fact: `${"long detail ".repeat(20)}${index}`,
    }),
  );
  const { party, dmOnly } = renderFactsForPrompt(many);
  assert.ok(party.length + dmOnly.length < 2600);
});

test("knownBy round-trips", () => {
  assert.equal(parseKnownBy("party"), "party");
  assert.equal(parseKnownBy("dm"), "dm");
  assert.deepEqual(parseKnownBy('["c1","c2"]'), ["c1", "c2"]);
  assert.equal(parseKnownBy("garbage"), "party");
  assert.equal(serializeKnownBy("dm"), "dm");
  assert.equal(serializeKnownBy(["c1"]), '["c1"]');
});

test("visibility matrix", () => {
  assert.equal(factVisibleTo("party", [], false), true);
  assert.equal(factVisibleTo("dm", ["c1"], false), false);
  assert.equal(factVisibleTo("dm", [], true), true);
  assert.equal(factVisibleTo(["c1"], ["c1"], false), true);
  assert.equal(factVisibleTo(["c1"], ["c2"], false), false);
  assert.equal(factVisibleTo([], ["c1"], false), false);
});

test("chapter JSON with facts parses and bounds", () => {
  const parsed = parseChapterJson(
    JSON.stringify({
      title: "The Fall of Dunfall",
      summary: "It fell.",
      highlights: ["The bridge broke."],
      facts: [
        { category: "world", subject: "Dunfall bridge", fact: "The bridge collapsed." },
        { category: "bogus", subject: "x", fact: "dropped" },
        ...Array.from({ length: 10 }, (_, index) => ({
          category: "npc",
          subject: `person ${index}`,
          fact: `Person ${index} did a thing.`,
        })),
      ],
    }),
    3,
  );
  assert.equal(parsed.facts.length, 8);
  assert.equal(parsed.facts[0].subject, "dunfall bridge");
  assert.ok(parsed.facts.every((fact) => fact.category !== "bogus"));
});

test("legacy chapter JSON without facts still parses", () => {
  const parsed = parseChapterJson(
    JSON.stringify({ title: "Old", summary: "s", highlights: ["h"] }),
    2,
  );
  assert.equal(parsed.title, "Old");
  assert.deepEqual(parsed.facts, []);
});

test("garbage chapter output falls back with empty facts", () => {
  const parsed = parseChapterJson("no json here", 5);
  assert.equal(parsed.title, "Chapter 5");
  assert.deepEqual(parsed.facts, []);
});

// Who someone is and where a place lies outlast the news about them. The
// facts are a campaign's own records (2026-12-26): each founding fact below
// was retired by the fact after it, and the story then contradicted it.
const VESH_IS = { id: "v1", category: "npc", subject: "vesh", source: "compaction", createdAt: "2026-12-26T17:21", fact: "Vesh is Maerin's apprentice who has lived alone in the drowned quarter for 111 days since the water took the street, scavenging from a larder and scriptorium upstairs." };
const VESH_SAW = { category: "npc", subject: "Vesh", fact: "Vesh confirmed that something stood at Maerin's door the last night she went down to the bell chamber and would not leave." };
const SCRIPTORIUM_LIES = { id: "s1", category: "location", subject: "scriptorium", source: "compaction", createdAt: "2026-12-26T18:31", fact: "The scriptorium lies two flights below the reading hall, reachable by a passage Vesh mapped; Maerin's surviving journals were kept there." };
const SCRIPTORIUM_EMPTY = { category: "location", subject: "scriptorium", fact: "The scriptorium below the reading hall was confirmed empty of movement, with half the shelves reduced to pulp and the rest too ruined to sleep on." };

test("news about a person or a place leaves the fact that introduced them standing", () => {
  assert.equal(foundingFactKept(VESH_SAW, [VESH_IS]), "v1");
  assert.equal(sameMatter(VESH_SAW.fact, VESH_IS.fact, "vesh"), false);
  // News that says again where the place lies ("below the reading hall")
  // speaks of the same matter and may stand in for the older line.
  assert.equal(foundingFactKept(SCRIPTORIUM_EMPTY, [SCRIPTORIUM_LIES]), null);
});

test("a fact about the same matter replaces the founding one, as an update does", () => {
  const tolling = { id: "b1", category: "location", subject: "the bell", source: "chapter", createdAt: "2026-12-26T17:27", fact: "Ilvane's last Magic Missile destroyed the Wardenless and the bell beyond the gate arch fell silent; when Ilvane held a sigil-stone aloft the bell began tolling again, slower than before." };
  const silent = { category: "location", subject: "the bell", fact: "After the Undertow was destroyed in the throat-stair, the bell fell silent, not paused but stopped, and stayed stopped through the party's rest." };
  assert.equal(foundingFactKept(silent, [tolling]), null);
  assert.equal(sameMatter(silent.fact, tolling.fact, "the bell"), true);
});

test("the founding fact is the oldest one from play: an off-screen line founds nothing, and other kinds of fact keep the old rule", () => {
  const offScreen = { id: "c0", category: "npc", subject: "corl", source: "simulation", createdAt: "2026-12-26T15:43", fact: "Off-screen, Neris outmaneuvered Corl in their rivalry; Corl lost ground and resents it." };
  const revealed = { id: "c1", category: "npc", subject: "corl", source: "chapter", createdAt: "2026-12-26T16:03", fact: "Corl, the old ferryman, revealed the ferry house was built over the stair entrance to hide the divers who never came back up." };
  const later = { id: "c2", category: "npc", subject: "corl", source: "chapter", createdAt: "2026-12-26T19:28", fact: "Corl told Ilvane that three people had gone into the lake since the bell stopped." };
  const news = { category: "npc", subject: "Corl", fact: "Corl agreed to row the big boat as far as the party needed over the drained lake, and no farther than the chapel." };
  assert.equal(foundingFactKept(news, [later, revealed, offScreen]), "c1");
  assert.equal(foundingFactKept({ category: "promise", subject: "corl", fact: "Corl was promised a second fare." }, [{ ...revealed, category: "promise" }]), null);
  assert.equal(foundingFactKept({ category: "npc", subject: "", fact: "Somebody was seen on the shingle." }, [revealed]), null);
});

test("facts on file about who and what the moment names reach the prompt when the sheet left them out, oldest first, three at most", () => {
  const like = (fact, knownBy = "party") => ({ category: fact.category, subject: fact.subject, fact: fact.fact, pinned: false, knownBy });
  // Newest first, as the turn lists them.
  const facts = [like({ category: "npc", subject: "vesh", fact: VESH_SAW.fact }), like(SCRIPTORIUM_EMPTY), like(SCRIPTORIUM_LIES), like(VESH_IS), like({ category: "npc", subject: "sten", fact: "Sten the net-mender was the first man taken by the lake." })];
  const shown = `- [People] vesh: ${VESH_SAW.fact}`;
  const about = sceneFacts(facts, shown, "Flooded Scriptorium\nIlvane asks Vesh what she remembers of the desk.");
  assert.deepEqual(about, [`- vesh: ${VESH_IS.fact}`, `- scriptorium: ${SCRIPTORIUM_LIES.fact}`, `- scriptorium: ${SCRIPTORIUM_EMPTY.fact}`]);
  assert.deepEqual(sceneFacts(facts, shown, "Harrowmere wharf\nGrusha hails the ferry."), [], "nobody on file is named");
  assert.deepEqual(sceneFacts([like(VESH_IS, "dm")], "", "Vesh speaks."), [], "a secret stays with the GM-only facts");
  assert.deepEqual(sceneFacts([like(VESH_IS)], `- [People] vesh: ${VESH_IS.fact}`, "Vesh speaks."), [], "a fact the sheet already shows is not said twice");
});

console.log(`${passed} fact tests passed`);
